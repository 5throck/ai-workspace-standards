// @version 1.0.0
/**
 * request-idempotency — server-side helper behind the optional `Idempotency-Key`
 * request header (ADR-0209, design 2026-12-09-server-side-idempotency-design D2/D3).
 *
 * The table `request_idempotency` (migration 0203) is a short-lived dedupe
 * record, scoped per actor, holding only a REFERENCE to the row the first
 * request created (never a response body). It is not an audit record; expired
 * rows are purged lazily inside the caller's write transaction, so an expired
 * row can never cause a primary-key clash and no in-process timer exists
 * (ADR-0019).
 *
 * Callers run `purgeExpired` -> `lookupIdempotency` -> (their own write) ->
 * `storeIdempotency` inside ONE `db.transaction(...).immediate()` block.
 */
import { createHash } from "node:crypto";
import type { Database } from "bun:sqlite";

/** Operation vocabulary — a code constant on purpose (no CHECK on the column). */
export type IdempotencyOperation =
  | "value_chain_link.create"
  | "value_chain_link.revise"
  | "value_chain_link.retire"
  | "target_costing.record";

/** 24 hours (design D3): lost-response retries and a second tab left open over a working day. */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export function isValidIdempotencyKey(key: string): boolean {
  return IDEMPOTENCY_KEY_PATTERN.test(key);
}

/** Thrown when the same actor reuses a key with a different normalized input (422). */
export class IdempotencyKeyReusedError extends Error {
  constructor(readonly operation: IdempotencyOperation) {
    super("idempotency_key_reused");
    this.name = "IdempotencyKeyReusedError";
  }
}

/** Thrown when a key matches but the row it created no longer exists (409). */
export class IdempotencyResourceGoneError extends Error {
  constructor(readonly operation: IdempotencyOperation) {
    super("idempotency_resource_gone");
    this.name = "IdempotencyResourceGoneError";
  }
}

/** JSON with object keys sorted recursively — key order never changes the hash. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

/** sha256 hex over the canonical JSON of the NORMALIZED input plus the project id. */
export function hashRequest(projectId: string, normalizedInput: unknown): string {
  return createHash("sha256").update(canonicalJson({ project_id: projectId, input: normalizedInput })).digest("hex");
}

export function expiryFor(now: string): string {
  return new Date(Date.parse(now) + IDEMPOTENCY_TTL_MS).toISOString();
}

/** Delete expired dedupe rows. Run first inside the write transaction. */
export function purgeExpired(db: Database, now: string): void {
  db.run("DELETE FROM request_idempotency WHERE expires_at < ?", [now]);
}

export type IdempotencyLookup =
  | { kind: "none" }
  | { kind: "replay"; resourceId: string };

/**
 * Look up (actor, operation, key). A hit with the same request hash is a replay;
 * a hit with a different hash throws IdempotencyKeyReusedError. The row's
 * project must also match: the project is part of the hash, so a different
 * project is reported as key reuse.
 */
export function lookupIdempotency(
  db: Database,
  opts: { actor: string; operation: IdempotencyOperation; key: string; requestHash: string },
): IdempotencyLookup {
  const row = db
    .query("SELECT request_hash, resource_id FROM request_idempotency WHERE actor_user_id = ? AND operation = ? AND idem_key = ?")
    .get(opts.actor, opts.operation, opts.key) as { request_hash: string; resource_id: string } | null;
  if (!row) return { kind: "none" };
  if (row.request_hash !== opts.requestHash) throw new IdempotencyKeyReusedError(opts.operation);
  return { kind: "replay", resourceId: row.resource_id };
}

export function storeIdempotency(
  db: Database,
  opts: { actor: string; operation: IdempotencyOperation; key: string; projectId: string; requestHash: string; resourceId: string; now: string },
): void {
  db.run(
    `INSERT INTO request_idempotency (actor_user_id, operation, idem_key, project_id, request_hash, resource_id, created_at, expires_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [opts.actor, opts.operation, opts.key, opts.projectId, opts.requestHash, opts.resourceId, opts.now, expiryFor(opts.now)],
  );
}
