// @version 1.0.0
// Tests for the test-only Bun-script spawn shim (tests/helpers/bun-script-bin-shim.ts):
// array/object argv, options pass-through, spawn + spawnSync, unrelated pass-through and
// reference-counted/disposed lifetime (restore exact originals unless another patch owns
// the global).
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerBunScriptBin } from "../helpers/bun-script-bin-shim";

const ROOTS: string[] = [];
const DISPOSERS: Array<() => void> = [];

afterEach(() => {
  for (const dispose of DISPOSERS.splice(0)) dispose();
  for (const dir of ROOTS.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

function makeScript(label: string, body: string): string {
  const root = mkdtempSync(join(tmpdir(), `bun-script-shim-${label}-`));
  ROOTS.push(root);
  const path = join(root, `${label}.ts`);
  writeFileSync(path, body);
  return path;
}

const echoScript = (tag: string): string =>
  `console.log(JSON.stringify({ tag: ${JSON.stringify(tag)}, argv: process.argv.slice(2), flag: process.env.SHIM_TEST_FLAG ?? null }));\n`;

async function text(stream: ReadableStream<Uint8Array>): Promise<string> {
  return await new Response(stream).text();
}

describe("bun-script-bin-shim", () => {
  test("translates array argv with Bun.spawn and preserves options", async () => {
    const bin = makeScript("array-bin", echoScript("registered"));
    DISPOSERS.push(registerBunScriptBin(bin));
    const proc = Bun.spawn([bin, "one", "two"], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, SHIM_TEST_FLAG: "kept" },
    });
    const out = await text(proc.stdout as ReadableStream<Uint8Array>);
    expect(await proc.exited).toBe(0);
    expect(JSON.parse(out.trim())).toEqual({ tag: "registered", argv: ["one", "two"], flag: "kept" });
  });

  test("translates object {cmd} argv with Bun.spawn and preserves options", async () => {
    const bin = makeScript("object-bin", echoScript("registered"));
    DISPOSERS.push(registerBunScriptBin(bin));
    const proc = Bun.spawn({
      cmd: [bin, "object-arg"],
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, SHIM_TEST_FLAG: "object-kept" },
    });
    const out = await text(proc.stdout as ReadableStream<Uint8Array>);
    expect(await proc.exited).toBe(0);
    expect(JSON.parse(out.trim())).toEqual({ tag: "registered", argv: ["object-arg"], flag: "object-kept" });
  });

  test("translates spawnSync array and object forms", () => {
    const bin = makeScript("sync-bin", echoScript("registered"));
    DISPOSERS.push(registerBunScriptBin(bin));
    const arrayResult = Bun.spawnSync([bin, "sync-array"], {
      stdout: "pipe",
      env: { ...process.env, SHIM_TEST_FLAG: "sync-kept" },
    });
    expect(arrayResult.exitCode).toBe(0);
    expect(JSON.parse(arrayResult.stdout.toString().trim())).toEqual({ tag: "registered", argv: ["sync-array"], flag: "sync-kept" });
    const objectResult = Bun.spawnSync({
      cmd: [bin, "sync-object"],
      stdout: "pipe",
      env: { ...process.env, SHIM_TEST_FLAG: "sync-object-kept" },
    });
    expect(objectResult.exitCode).toBe(0);
    expect(JSON.parse(objectResult.stdout.toString().trim())).toEqual({ tag: "registered", argv: ["sync-object"], flag: "sync-object-kept" });
  });

  test("leaves unrelated commands untouched", async () => {
    const registered = makeScript("registered-only", echoScript("registered"));
    const unrelated = makeScript("unrelated", echoScript("unrelated"));
    DISPOSERS.push(registerBunScriptBin(registered));
    const proc = Bun.spawn([process.execPath, unrelated, "plain"], { stdout: "pipe" });
    const out = await text(proc.stdout as ReadableStream<Uint8Array>);
    expect(await proc.exited).toBe(0);
    expect(JSON.parse(out.trim())).toEqual({ tag: "unrelated", argv: ["plain"], flag: null });
    const sync = Bun.spawnSync([process.execPath, unrelated, "plain-sync"], { stdout: "pipe" });
    expect(sync.exitCode).toBe(0);
    expect(JSON.parse(sync.stdout.toString().trim())).toEqual({ tag: "unrelated", argv: ["plain-sync"], flag: null });
  });

  test("reference-counted, idempotent registration restores exact originals after the last release", () => {
    const originalSpawn = Bun.spawn;
    const originalSpawnSync = Bun.spawnSync;
    const pathA = "C:/shim-fixture/a.js";
    const pathB = "C:/shim-fixture/b.js";
    const disposeA = registerBunScriptBin(pathA);
    const disposeA2 = registerBunScriptBin(pathA);
    const disposeB = registerBunScriptBin(pathB);
    expect(Bun.spawn).not.toBe(originalSpawn);
    expect(Bun.spawnSync).not.toBe(originalSpawnSync);
    disposeA();
    disposeA();
    expect(Bun.spawn).not.toBe(originalSpawn); // duplicate A ref and B still live
    disposeA2();
    expect(Bun.spawn).not.toBe(originalSpawn); // B still live; A count removed
    disposeB();
    disposeB(); // idempotent
    expect(Bun.spawn).toBe(originalSpawn);
    expect(Bun.spawnSync).toBe(originalSpawnSync);
  });

  test("does not clobber another patch that replaced a global after this shim", () => {
    const originalSpawn = Bun.spawn;
    const originalSpawnSync = Bun.spawnSync;
    const dispose = registerBunScriptBin("C:/shim-fixture/external.js");
    const otherSpawn = ((...args: unknown[]) => Reflect.apply(originalSpawn, Bun, args)) as unknown as typeof Bun.spawn;
    const otherSpawnSync = ((...args: unknown[]) => Reflect.apply(originalSpawnSync, Bun, args)) as unknown as typeof Bun.spawnSync;
    Bun.spawn = otherSpawn;
    Bun.spawnSync = otherSpawnSync;
    try {
      dispose();
      expect(Bun.spawn).toBe(otherSpawn);
      expect(Bun.spawnSync).toBe(otherSpawnSync);
    } finally {
      Bun.spawn = originalSpawn;
      Bun.spawnSync = originalSpawnSync;
    }
  });
});
