import { describe, expect, test } from "bun:test";
import {
  canonicalJson,
  createIdempotencySlot,
  feedbackKindOfFailure,
  outcomeOfSuccess,
  shouldSettleAfterFailure,
} from "../../app/web-next/lib/idempotency-key.ts";

const KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function counterSlot() {
  let n = 0;
  return createIdempotencySlot(() => `key-${String(++n).padStart(16, "0")}`);
}

describe("createIdempotencySlot", () => {
  test("same payload reuses the key; key order is irrelevant", () => {
    const slot = counterSlot();
    const a = slot.keyFor({ a: 1, b: [1, 2], c: null });
    expect(slot.keyFor({ c: null, b: [1, 2], a: 1 })).toBe(a);
  });

  test("a changed value regenerates the key", () => {
    const slot = counterSlot();
    const a = slot.keyFor({ elasticity: 0.5 });
    const b = slot.keyFor({ elasticity: 0.6 });
    expect(b).not.toBe(a);
    expect(slot.keyFor({ elasticity: 0.6 })).toBe(b);
  });

  test("settle clears the key; the next call generates a new one", () => {
    const slot = counterSlot();
    const a = slot.keyFor({ x: 1 });
    slot.settle();
    expect(slot.keyFor({ x: 1 })).not.toBe(a);
  });

  test("undefined fields do not change the fingerprint", () => {
    const slot = counterSlot();
    const a = slot.keyFor({ x: 1, y: undefined });
    expect(slot.keyFor({ x: 1 })).toBe(a);
  });

  test("the default generator satisfies the server key pattern", () => {
    const key = createIdempotencySlot().keyFor({ x: 1 });
    expect(KEY_PATTERN.test(key)).toBe(true);
  });
});

describe("canonicalJson", () => {
  test("sorts nested keys", () => {
    expect(canonicalJson({ b: { z: 1, a: 2 }, a: 1 })).toBe('{"a":1,"b":{"a":2,"z":1}}');
  });
});

describe("shouldSettleAfterFailure", () => {
  test("clears after 409 and 422", () => {
    expect(shouldSettleAfterFailure({ status: 409, code: "duplicate_link" })).toBe(true);
    expect(shouldSettleAfterFailure({ status: 409, code: "idempotency_resource_gone" })).toBe(true);
    expect(shouldSettleAfterFailure({ status: 422, code: "idempotency_key_reused" })).toBe(true);
  });

  test("keeps after 400, 5xx, timeouts, invalid_response and non-API errors", () => {
    expect(shouldSettleAfterFailure({ status: 400, code: "invalid_idempotency_key" })).toBe(false);
    expect(shouldSettleAfterFailure({ status: 500, code: "internal" })).toBe(false);
    expect(shouldSettleAfterFailure({ status: 503, code: "unavailable" })).toBe(false);
    expect(shouldSettleAfterFailure({ status: 0, code: "invalid_response" })).toBe(false);
    expect(shouldSettleAfterFailure(new TypeError("Failed to fetch"))).toBe(false);
    expect(shouldSettleAfterFailure(null)).toBe(false);
  });

  test("retry flow: kept key is reused after an error, regenerated after a 409", () => {
    const slot = counterSlot();
    const first = slot.keyFor({ x: 1 });
    const err = { status: 500 };
    if (shouldSettleAfterFailure(err)) slot.settle();
    expect(slot.keyFor({ x: 1 })).toBe(first);
    if (shouldSettleAfterFailure({ status: 409 })) slot.settle();
    expect(slot.keyFor({ x: 1 })).not.toBe(first);
  });
});

describe("response mapping", () => {
  test("outcomeOfSuccess", () => {
    expect(outcomeOfSuccess({ idempotent_replay: true })).toBe("replayed");
    expect(outcomeOfSuccess({ as_of: "x" })).toBe("created");
    expect(outcomeOfSuccess(undefined)).toBe("created");
  });

  test("feedbackKindOfFailure: duplicate_link is info, the rest are errors", () => {
    expect(feedbackKindOfFailure({ status: 409, code: "duplicate_link" })).toBe("info");
    expect(feedbackKindOfFailure({ status: 409, code: "idempotency_resource_gone" })).toBe("error");
    expect(feedbackKindOfFailure({ status: 422, code: "idempotency_key_reused" })).toBe("error");
    expect(feedbackKindOfFailure({ status: 400, code: "invalid_idempotency_key" })).toBe("error");
    expect(feedbackKindOfFailure(new Error("x"))).toBe("error");
  });
});
