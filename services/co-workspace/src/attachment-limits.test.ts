import { expect, test } from "bun:test";
import { readAttachmentBytes } from "./attachment-limits";

function bytes(...parts: number[][]): ReadableStream<Uint8Array> {
  return new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new Uint8Array(p)); c.close(); } });
}

test("accepts bytes at the limit across chunks", async () => {
  expect([...await readAttachmentBytes(bytes([1, 2], [3]), 3)]).toEqual([1, 2, 3]);
});
test("rejects streaming data over the limit", async () => {
  expect(readAttachmentBytes(bytes([1, 2], [3, 4]), 3)).rejects.toThrow("attachment too large");
});

test("rejects invalid limits and accepts an empty stream", async () => {
  await expect(readAttachmentBytes(bytes(), -1)).rejects.toThrow("invalid limit");
  expect([...await readAttachmentBytes(bytes(), 0)]).toEqual([]);
});
