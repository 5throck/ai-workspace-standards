// @version 1.0.0
// Tamper-evident audit_log chain primitives (ADR-0240, design
// 2026-12-22-audit-followups-design §4.2).
//
// Pure module shared by the append writer (db/lib/access-control.ts) and the
// read-only verifier (scripts/co-newbiz/verify-audit-chain.ts). It owns the
// canonical row payload, the optional HMAC key configuration, and the hash
// computation/verification. Key secrets never appear in a row, log, error
// message or verification output.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const AUDIT_CHAIN_GENESIS = "GENESIS";
export const AUDIT_CHAIN_VERSION = "co-newbiz-audit-chain-v1";

/** Schema/config fail-closed error codes (message prefix carries the code). */
export const AUDIT_CHAIN_HMAC_CONFIG_INVALID = "audit_chain_hmac_config_invalid";
export const AUDIT_CHAIN_SCHEMA_MISMATCH = "audit_chain_schema_mismatch";
export const AUDIT_CHAIN_HEAD_MISSING = "audit_chain_head_missing";

const KEY_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

export class AuditChainConfigError extends Error {
  readonly code = AUDIT_CHAIN_HMAC_CONFIG_INVALID;
  constructor(reason: string) {
    super(`${AUDIT_CHAIN_HMAC_CONFIG_INVALID}: ${reason}`);
    this.name = "AuditChainConfigError";
  }
}

/** The stored row fields that feed the chain, in canonical order. */
export interface AuditChainCanonicalRow {
  id: string;
  actor_user_id: string;
  action: string;
  target: string;
  created_at: string;
  ip: string | null;
  user_agent: string | null;
  route: string | null;
  detail: string | null;
  attempted_user_id: string | null;
  chain_seq: number;
  prev_hash: string;
}

export type AuditChainHashMode = "unkeyed" | "hmac";

export interface AuditChainKeys {
  mode: AuditChainHashMode;
  /** Active key id for new writes (null in unkeyed mode). */
  activeKeyId: string | null;
  /** Full key map (used by verification for rotation: old rows keep old ids). */
  keys: Readonly<Record<string, string>>;
}

function normalizeField(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  return String(value);
}

/**
 * Deterministic canonical payload: the fixed field array, null-normalized,
 * prefixed with the chain version line. Verification recomputes this from the
 * exact stored row values (already sanitized by appendAudit), so it needs no
 * access to application objects.
 */
export function canonicalAuditChainPayload(row: AuditChainCanonicalRow): string {
  const fields = [
    row.id,
    row.actor_user_id,
    row.action,
    row.target,
    row.created_at,
    row.ip,
    row.user_agent,
    row.route,
    row.detail,
    row.attempted_user_id,
    row.chain_seq,
    row.prev_hash,
  ].map(normalizeField);
  return `${AUDIT_CHAIN_VERSION}\n${JSON.stringify(fields)}`;
}

let warnedUnkeyed = false;

/** Test seam: forget the one-time unkeyed-mode warning latch. */
export function resetAuditChainWarningForTests(): void {
  warnedUnkeyed = false;
}

function parseKeyMap(raw: string): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AuditChainConfigError("CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS is not valid JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AuditChainConfigError("CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS must be a JSON object mapping key id to secret");
  }
  const map: Record<string, string> = {};
  for (const [keyId, secret] of Object.entries(parsed as Record<string, unknown>)) {
    if (!KEY_ID_RE.test(keyId)) {
      throw new AuditChainConfigError(
        `invalid key id in CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS (expected [A-Za-z0-9_-]{1,32})`,
      );
    }
    if (typeof secret !== "string" || secret.length === 0) {
      throw new AuditChainConfigError(
        `key '${keyId}' in CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS must be a non-empty string secret`,
      );
    }
    map[keyId] = secret;
  }
  return map;
}

/**
 * Resolve the chain key configuration from env. Fail closed on malformed or
 * partial HMAC configuration; unkeyed SHA-256 is the documented fallback when
 * no key is configured at all (one-time process warning).
 */
export function resolveAuditChainKeys(env: Record<string, string | undefined> = process.env): AuditChainKeys {
  const rawKeyId = env.CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID;
  const activeKeyId = rawKeyId && rawKeyId.trim().length > 0 ? rawKeyId.trim() : "k1";
  if (!KEY_ID_RE.test(activeKeyId)) {
    throw new AuditChainConfigError("CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID is not a valid key id");
  }

  const rawMap = env.CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS;
  if (rawMap !== undefined && rawMap.trim().length > 0) {
    const keys = parseKeyMap(rawMap);
    if (!(activeKeyId in keys)) {
      throw new AuditChainConfigError(
        `active key id '${activeKeyId}' is not present in CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS`,
      );
    }
    return { mode: "hmac", activeKeyId, keys };
  }

  const rawKey = env.CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY;
  if (rawKey !== undefined && rawKey.trim().length > 0) {
    return { mode: "hmac", activeKeyId, keys: { [activeKeyId]: rawKey } };
  }

  if (!warnedUnkeyed) {
    warnedUnkeyed = true;
    console.warn("[audit-chain] CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY unset; audit_log chain is unkeyed sha256");
  }
  return { mode: "unkeyed", activeKeyId: null, keys: {} };
}

/** Compute the `row_hash` string for one canonical payload. */
export function hashAuditChainRow(payload: string, keys: AuditChainKeys): string {
  if (keys.mode === "hmac") {
    const keyId = keys.activeKeyId;
    if (!keyId || !(keyId in keys.keys)) {
      throw new AuditChainConfigError("active HMAC key is not configured");
    }
    const secret = keys.keys[keyId];
    if (typeof secret !== "string" || secret.length === 0) {
      throw new AuditChainConfigError(`active HMAC key '${keyId}' has no secret`);
    }
    const digest = createHmac("sha256", secret).update(payload).digest("hex");
    return `hmac-sha256:${keyId}:${digest}`;
  }
  const digest = createHash("sha256").update(payload).digest("hex");
  return `sha256:${digest}`;
}

export type ParsedAuditRowHash =
  | { algorithm: "sha256"; hex: string }
  | { algorithm: "hmac-sha256"; keyId: string; hex: string }
  | { algorithm: "invalid" };

const HEX64_RE = /^[0-9a-f]{64}$/;

/** Parse the algorithm/key-id prefix stored in `row_hash`. */
export function parseAuditRowHash(rowHash: string): ParsedAuditRowHash {
  if (rowHash.startsWith("sha256:")) {
    const hex = rowHash.slice("sha256:".length);
    return HEX64_RE.test(hex) ? { algorithm: "sha256", hex } : { algorithm: "invalid" };
  }
  if (rowHash.startsWith("hmac-sha256:")) {
    const rest = rowHash.slice("hmac-sha256:".length);
    const sep = rest.indexOf(":");
    if (sep <= 0) return { algorithm: "invalid" };
    const keyId = rest.slice(0, sep);
    const hex = rest.slice(sep + 1);
    if (!KEY_ID_RE.test(keyId) || !HEX64_RE.test(hex)) return { algorithm: "invalid" };
    return { algorithm: "hmac-sha256", keyId, hex };
  }
  return { algorithm: "invalid" };
}

export type AuditRowHashVerification =
  | { ok: true }
  | { ok: false; reason: "malformed_hash" | "mismatch" }
  | { ok: false; reason: "key_missing"; keyId: string };

function constantTimeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Recompute the row hash with the algorithm/key id encoded in `rowHash` and
 * compare constant-time. A referenced key id absent from the configured key
 * map is reported as `key_missing` (configuration error, never a tamper
 * verdict).
 */
export function verifyAuditRowHash(payload: string, rowHash: string, keys: AuditChainKeys): AuditRowHashVerification {
  const parsed = parseAuditRowHash(rowHash);
  if (parsed.algorithm === "invalid") return { ok: false, reason: "malformed_hash" };
  let expectedHex: string;
  if (parsed.algorithm === "sha256") {
    expectedHex = createHash("sha256").update(payload).digest("hex");
  } else {
    const secret = keys.keys[parsed.keyId];
    if (typeof secret !== "string" || secret.length === 0) {
      return { ok: false, reason: "key_missing", keyId: parsed.keyId };
    }
    expectedHex = createHmac("sha256", secret).update(payload).digest("hex");
  }
  return constantTimeHexEqual(expectedHex, parsed.hex) ? { ok: true } : { ok: false, reason: "mismatch" };
}
