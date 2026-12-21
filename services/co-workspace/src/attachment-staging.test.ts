import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AttachmentStaging } from "./attachment-staging";

test("staging rejects cross-tenant use and limits concurrent files", async () => {
  const root = await mkdtemp(join(tmpdir(), "attachments-test-"));
  const owner = { principal: "alice", tenantId: "a", turnId: "1" };
  try {
    const stage = await AttachmentStaging.create(root, owner);
    const source = () => new Blob(["x"]).stream();
    await expect(stage.add({ ...owner, tenantId: "b" }, source())).rejects.toThrow("owner mismatch");
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => stage.add(owner, source())));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(5);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    await stage.dispose();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("dispose waits for inflight uploads and rejects new uploads", async () => {
  const root = await mkdtemp(join(tmpdir(), "attachments-test-"));
  const owner = { principal: "alice", tenantId: "a", turnId: "1" };
  try {
    const stage = await AttachmentStaging.create(root, owner);
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const pending = stage.add(owner, new ReadableStream({ start(c) { streamController = c; } }));
    const disposed = stage.dispose();
    await expect(stage.add(owner, new Blob(["x"]).stream())).rejects.toThrow("closed");
    streamController.enqueue(new Uint8Array([1]));
    streamController.close();
    await pending;
    await disposed;
  } finally { await rm(root, { recursive: true, force: true }); }
});
