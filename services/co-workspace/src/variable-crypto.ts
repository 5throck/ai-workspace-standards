/**
 * Variable-store envelope encryption (design 2026-12-19 co-workspace environment variables §2).
 * Node built-ins only: HKDF-SHA-256 subkeys, AES-256-GCM values and DEK wraps, HMAC KCV.
 *
 * Every associated-data string is a fixed domain label followed by each field as a 4-byte
 * big-endian length and its bytes/UTF-8 bytes (numbers are encoded as decimal UTF-8).
 */

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

export const WRAP_KEY_INFO = "co-workspace/variables/wrap/v1";
export const KCV_KEY_INFO = "co-workspace/variables/kcv/v1";
export const WRAP_INFO = WRAP_KEY_INFO;
export const KCV_INFO = KCV_KEY_INFO;
export const VALUE_AD_LABEL = "co-workspace/variables/value/v1";
export const DEK_AD_LABEL = "co-workspace/variables/dek/v1";
export const HISTORY_AD_LABEL = "co-workspace/variables/history/v1";
export const KCV_MESSAGE_LABEL = "co-workspace/variables/kcv/v1";

export const AES_KEY_BYTES = 32;
export const GCM_NONCE_BYTES = 12;
export const GCM_TAG_BYTES = 16;

export type VariableCryptoFailure = "auth_failed" | "missing_version";

/** Typed crypto failure — never includes key material or plaintext. */
export class VariableCryptoError extends Error {
  readonly reason: VariableCryptoFailure;
  declare readonly cause: VariableCryptoFailure;
  constructor(reason: VariableCryptoFailure, message?: string) {
    super(message ?? (reason === "missing_version" ? "variable KEK version is unavailable" : "variable authentication failed"));
    this.name = "VariableCryptoError";
    this.reason = reason;
    // Assign the standard Error cause as the typed reason while keeping the message safe.
    (this as { cause: VariableCryptoFailure }).cause = reason;
  }
}

export interface DerivedSubkeys {
  wrapKey: Buffer;
  kcvKey: Buffer;
}

function assertKek(kek: Buffer): void {
  if (!Buffer.isBuffer(kek) || kek.length !== AES_KEY_BYTES) {
    throw new Error("variable KEK must decode to exactly 32 bytes");
  }
}

function assertInstallId(installId: Buffer): void {
  if (!Buffer.isBuffer(installId) || installId.length !== 16) {
    throw new Error("variable install id must decode to exactly 16 bytes");
  }
}

/** HKDF-SHA-256 with salt = install id, separate wrap and key-check subkeys. */
export function deriveSubkeys(kek: Buffer, installId: Buffer): DerivedSubkeys {
  assertKek(kek);
  assertInstallId(installId);
  const wrapKey = Buffer.from(hkdfSync("sha256", kek, installId, Buffer.from(WRAP_KEY_INFO, "utf8"), AES_KEY_BYTES));
  const kcvKey = Buffer.from(hkdfSync("sha256", kek, installId, Buffer.from(KCV_KEY_INFO, "utf8"), AES_KEY_BYTES));
  return { wrapKey, kcvKey };
}

export type AdField = string | number | Buffer | Uint8Array;

/** Domain label + length-prefixed fields (4-byte big-endian length + bytes). */
export function encodeAssociatedData(label: string, fields: AdField[]): Buffer {
  const parts: Buffer[] = [Buffer.from(label, "utf8")];
  for (const field of fields) {
    const bytes =
      Buffer.isBuffer(field) ? field
      : field instanceof Uint8Array ? Buffer.from(field)
      : Buffer.from(String(field), "utf8");
    const len = Buffer.allocUnsafe(4);
    len.writeUInt32BE(bytes.length, 0);
    parts.push(len, bytes);
  }
  return Buffer.concat(parts);
}

export interface ValueAdFields {
  installId: Buffer;
  id: string;
  scope: string;
  scopeId: string;
  name: string;
  kind: "plain" | "secret";
  version: number;
}

export interface DekAdFields {
  installId: Buffer;
  id: string;
  kekVersion: number;
}

export interface HistoryAdFields {
  installId: Buffer;
  id: string;
  version: number;
}

export function valueAssociatedData(f: ValueAdFields): Buffer {
  return encodeAssociatedData(VALUE_AD_LABEL, [
    f.installId,
    f.id,
    f.scope,
    f.scopeId,
    f.name,
    f.kind,
    f.version,
  ]);
}

export function dekAssociatedData(f: DekAdFields): Buffer {
  return encodeAssociatedData(DEK_AD_LABEL, [f.installId, f.id, f.kekVersion]);
}

export function historyAssociatedData(f: HistoryAdFields): Buffer {
  return encodeAssociatedData(HISTORY_AD_LABEL, [f.installId, f.id, f.version]);
}

// Aliases for callers that use "attached data" wording.
export const buildValueAd = valueAssociatedData;
export const buildDekAd = dekAssociatedData;
export const buildHistoryAd = historyAssociatedData;

/** HMAC-SHA-256 over the fixed KCV label + install id, keyed by kcv_key. */
export function computeKcv(kcvKey: Buffer, installId: Buffer): Buffer {
  if (!Buffer.isBuffer(kcvKey) || kcvKey.length !== AES_KEY_BYTES) {
    throw new Error("variable kcv key must be 32 bytes");
  }
  assertInstallId(installId);
  const message = encodeAssociatedData(KCV_MESSAGE_LABEL, [installId]);
  return createHmac("sha256", kcvKey).update(message).digest();
}

/** Constant-time KCV comparison; length mismatch is an ordinary mismatch. */
export function kcvMatches(expected: Buffer | Uint8Array | null | undefined, actual: Buffer | Uint8Array | null | undefined): boolean {
  if (!expected || !actual) return false;
  const a = Buffer.isBuffer(expected) ? expected : Buffer.from(expected);
  const b = Buffer.isBuffer(actual) ? actual : Buffer.from(actual);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
export const verifyKcv = kcvMatches;

function gcmEncrypt(key: Buffer, nonce: Buffer, ad: Buffer, plaintext: Buffer): Buffer {
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: GCM_TAG_BYTES });
  cipher.setAAD(ad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([ciphertext, tag]);
}

function gcmDecrypt(key: Buffer, nonce: Buffer, ad: Buffer, sealed: Buffer): Buffer {
  if (!Buffer.isBuffer(nonce) || nonce.length !== GCM_NONCE_BYTES) {
    throw new VariableCryptoError("auth_failed");
  }
  if (!Buffer.isBuffer(sealed) || sealed.length < GCM_TAG_BYTES) {
    throw new VariableCryptoError("auth_failed");
  }
  const ciphertext = sealed.subarray(0, sealed.length - GCM_TAG_BYTES);
  const tag = sealed.subarray(sealed.length - GCM_TAG_BYTES);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: GCM_TAG_BYTES });
    decipher.setAAD(ad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new VariableCryptoError("auth_failed");
  }
}

export interface WrappedDek {
  wrappedDek: Buffer;
  wrapNonce: Buffer;
}

export function wrapDek(dek: Buffer, wrapKey: Buffer, ad: Buffer): WrappedDek {
  if (!Buffer.isBuffer(dek) || dek.length !== AES_KEY_BYTES) {
    throw new Error("variable DEK must be 32 bytes");
  }
  const wrapNonce = randomBytes(GCM_NONCE_BYTES);
  return { wrappedDek: gcmEncrypt(wrapKey, wrapNonce, ad, dek), wrapNonce };
}

export function unwrapDek(input: { wrappedDek: Buffer; wrapNonce: Buffer; wrapKey: Buffer; ad: Buffer }): Buffer {
  const dek = gcmDecrypt(input.wrapKey, input.wrapNonce, input.ad, input.wrappedDek);
  if (dek.length !== AES_KEY_BYTES) throw new VariableCryptoError("auth_failed");
  return dek;
}

export interface EncryptedValue {
  ciphertext: Buffer;
  nonce: Buffer;
  wrappedDek: Buffer;
  wrapNonce: Buffer;
  valueBytes: number;
  kekVersion: number;
}

export interface ValueCryptoContext extends ValueAdFields {
  kek: Buffer;
  kekVersion: number;
}

function toPlaintextBytes(value: string | Uint8Array): Buffer {
  return typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
}

/** Encrypt a value under a fresh 256-bit DEK; ciphertext stores ciphertext||tag. */
export function encryptValue(ctx: ValueCryptoContext, value: string | Uint8Array): EncryptedValue {
  const plaintext = toPlaintextBytes(value);
  const { wrapKey } = deriveSubkeys(ctx.kek, ctx.installId);
  const dek = randomBytes(AES_KEY_BYTES);
  const nonce = randomBytes(GCM_NONCE_BYTES);
  const valueAd = valueAssociatedData(ctx);
  const ciphertext = gcmEncrypt(dek, nonce, valueAd, plaintext);
  const wrapAd = dekAssociatedData({ installId: ctx.installId, id: ctx.id, kekVersion: ctx.kekVersion });
  const { wrappedDek, wrapNonce } = wrapDek(dek, wrapKey, wrapAd);
  return {
    ciphertext,
    nonce,
    wrappedDek,
    wrapNonce,
    valueBytes: plaintext.length,
    kekVersion: ctx.kekVersion,
  };
}

export interface StoredCipherFields {
  ciphertext: Buffer;
  nonce: Buffer;
  wrappedDek: Buffer;
  wrapNonce: Buffer;
  kekVersion: number;
}

export type DecryptValueInput = ValueAdFields & {
  kek: Buffer;
} & StoredCipherFields;

/** Decrypt a live value; any tamper/binding mismatch throws auth_failed. */
export function decryptValue(input: DecryptValueInput): string {
  const wrapKey = deriveSubkeys(input.kek, input.installId).wrapKey;
  const wrapAd = dekAssociatedData({
    installId: input.installId,
    id: input.id,
    kekVersion: input.kekVersion,
  });
  const dek = unwrapDek({
    wrappedDek: input.wrappedDek,
    wrapNonce: input.wrapNonce,
    wrapKey,
    ad: wrapAd,
  });
  const ad = valueAssociatedData({
    installId: input.installId,
    id: input.id,
    scope: input.scope,
    scopeId: input.scopeId,
    name: input.name,
    kind: input.kind,
    version: input.version,
  });
  return gcmDecrypt(dek, input.nonce, ad, input.ciphertext).toString("utf8");
}

export interface HistoryCryptoContext extends HistoryAdFields {
  kek: Buffer;
  kekVersion: number;
}

export type DecryptHistoryInput = HistoryAdFields & {
  kek: Buffer;
} & StoredCipherFields;

/** Encrypt a history entry under its own label and fresh DEK. */
export function encryptHistoryValue(ctx: HistoryCryptoContext, value: string | Uint8Array): EncryptedValue {
  const plaintext = toPlaintextBytes(value);
  const { wrapKey } = deriveSubkeys(ctx.kek, ctx.installId);
  const dek = randomBytes(AES_KEY_BYTES);
  const nonce = randomBytes(GCM_NONCE_BYTES);
  const ad = historyAssociatedData({ installId: ctx.installId, id: ctx.id, version: ctx.version });
  const ciphertext = gcmEncrypt(dek, nonce, ad, plaintext);
  const wrapAd = dekAssociatedData({ installId: ctx.installId, id: ctx.id, kekVersion: ctx.kekVersion });
  const { wrappedDek, wrapNonce } = wrapDek(dek, wrapKey, wrapAd);
  return {
    ciphertext,
    nonce,
    wrappedDek,
    wrapNonce,
    valueBytes: plaintext.length,
    kekVersion: ctx.kekVersion,
  };
}

/** Decrypt a history entry; a live ciphertext swapped in fails authentication. */
export function decryptHistoryValue(input: DecryptHistoryInput): string {
  const wrapKey = deriveSubkeys(input.kek, input.installId).wrapKey;
  const wrapAd = dekAssociatedData({
    installId: input.installId,
    id: input.id,
    kekVersion: input.kekVersion,
  });
  const dek = unwrapDek({
    wrappedDek: input.wrappedDek,
    wrapNonce: input.wrapNonce,
    wrapKey,
    ad: wrapAd,
  });
  const ad = historyAssociatedData({ installId: input.installId, id: input.id, version: input.version });
  return gcmDecrypt(dek, input.nonce, ad, input.ciphertext).toString("utf8");
}

/** Sizes of secrets are displayed only as buckets; exact value_bytes stays server-side. */
export type ValueSizeBucket = "< 256 B" | "< 1 KB" | "≤ 4 KB";
export function valueSizeBucket(bytes: number): ValueSizeBucket {
  if (bytes < 256) return "< 256 B";
  if (bytes < 1024) return "< 1 KB";
  return "≤ 4 KB";
}
