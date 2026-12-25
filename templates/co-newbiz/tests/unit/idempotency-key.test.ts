// @version 1.0.0
/**
 * Pure tests for the server-side idempotency helpers (ADR-0209, design
 * 2026-12-09-server-side-idempotency-design D2/D3/D8): key format, canonical
 * JSON, request hash and TTL arithmetic. No database. The client-side key slot
 * (PR B, app/web-next/lib/idempotency-key.ts) adds its own cases to this file.
 */
import { test, expect, describe } from "bun:test";
import {
  IDEMPOTENCY_TTL_MS,
  canonicalJson,
  expiryFor,
  hashRequest,
  isValidIdempotencyKey,
} from "../../db/lib/request-idempotency.ts";

describe("isValidIdempotencyKey", () => {
  test("accepts a UUID and the 16 and 128 character bounds", () => {
    expect(isValidIdempotencyKey(crypto.randomUUID())).toBe(true);
    expect(isValidIdempotencyKey("a".repeat(16))).toBe(true);
    expect(isValidIdempotencyKey("A_b-9".repeat(25) + "abc")).toBe(true); // 128
  });
  test("rejects too short, too long, empty and forbidden characters", () => {
    expect(isValidIdempotencyKey("a".repeat(15))).toBe(false);
    expect(isValidIdempotencyKey("a".repeat(129))).toBe(false);
    expect(isValidIdempotencyKey("")).toBe(false);
    expect(isValidIdempotencyKey("aaaaaaaaaaaaaaa!")).toBe(false);
    expect(isValidIdempotencyKey("aaaaaaaa aaaaaaaa")).toBe(false);
    expect(isValidIdempotencyKey("aaaaaaaaaaaaaaaa\n")).toBe(false);
  });
});

describe("canonicalJson / hashRequest", () => {
  test("object key order does not matter, at any depth", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [1, { y: 2, z: 1 }] }, b: 1 }));
  });
  test("array order and values do matter", () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
  });
  test("hash is deterministic, key-order independent and a 64-char hex sha256", () => {
    const h = hashRequest("P1", { x: 1, y: [1, 2] });
    expect(h).toBe(hashRequest("P1", { y: [1, 2], x: 1 }));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
  test("a changed input or a changed project changes the hash", () => {
    expect(hashRequest("P1", { x: 1 })).not.toBe(hashRequest("P1", { x: 2 }));
    expect(hashRequest("P1", { x: 1 })).not.toBe(hashRequest("P2", { x: 1 }));
  });
  test("null and absent optional fields are not confused with a value", () => {
    expect(hashRequest("P1", { x: null })).not.toBe(hashRequest("P1", { x: 0 }));
  });
});

describe("expiryFor", () => {
  test("is exactly 24 hours after the write time", () => {
    expect(IDEMPOTENCY_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(expiryFor("2026-12-09T10:00:00.000Z")).toBe("2026-12-10T10:00:00.000Z");
  });
});
