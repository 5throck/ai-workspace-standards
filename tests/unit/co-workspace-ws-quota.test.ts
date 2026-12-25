/** The workspace limits (size and number of files) also cover what a script or code writes into
 * the mounted folders. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { JobStore } from "../../services/co-workspace/src/workspace/jobs";
import { ensureWorkspace } from "../../services/co-workspace/src/workspace/paths";
import { usage } from "../../services/co-workspace/src/workspace/quota";
import { runTool } from "../../services/co-workspace/src/workspace/runner";
import { createTools } from "../../services/co-workspace/src/workspace/tools";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";
// Root reads a folder of mode 000, so the unreadable-folder case cannot be built.
const root = process.getuid?.() === 0;
const QUOTA = 10_000;
const MAX_FILES = 50;
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-quota-")));
let fake: ReturnType<typeof fakeDocker>;
let cfg: WorkspaceConfig;
let n = 0;

/** Each test has its own user, so its own workspace. */
const user = () => ({ userId: String(++n).padStart(24, "0"), conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" });
const run = async (caller: ReturnType<typeof user>) =>
  createTools(cfg).find((t) => t.name === "run_code")!.run({ language: "bun", code: "x" }, { caller, signal: new AbortController().signal });
const workspace = async (caller: ReturnType<typeof user>) => (await ensureWorkspace(cfg, caller)).conversation;
const kills = () => fake.calls().filter((c) => c.argv[0] === "kill").length;

beforeAll(() => {
  if (!posix) return;
  fake = fakeDocker();
  cfg = {
    ...loadWorkspaceConfig({
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
      WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult", WORKSPACE_QUOTA_BYTES: String(QUOTA),
      WORKSPACE_MAX_FILES: String(MAX_FILES),
    }),
    dockerBin: fake.bin,
  };
});
beforeEach(() => posix && fake.behave({}));
afterAll(() => {
  fake?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!posix)("workspace quota for scripts and code", () => {
  test("a run that stays below the quota is not touched", async () => {
    fake.behave({ stdout: "ran", writeBytes: 1000 });
    const r = await run(user());
    expect(r.isError).toBeFalsy();
    expect(r.text).not.toContain("quota");
  });

  test("a run that grows past the quota is killed while it runs", async () => {
    fake.behave({ writeBytes: QUOTA + 1, sleepMs: 20_000 });
    const before = kills();
    const started = Date.now();
    const r = await run(user());
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(kills()).toBeGreaterThan(before);
    expect(r.isError).toBe(true);
    expect(r.text).toContain(`quota of ${QUOTA} bytes`);
  }, 30_000);

  test("a write that ends before the first measurement is still reported", async () => {
    fake.behave({ stdout: "ran", writeBytes: QUOTA + 1 });
    const r = await run(user());
    expect(r.isError).toBe(true);
    expect(r.text).toContain(`quota of ${QUOTA} bytes`);
  });

  test("a workspace that is already over the quota can delete files but not grow", async () => {
    const caller = user();
    const conversation = await workspace(caller);
    writeFileSync(join(conversation, "output/old.bin"), new Uint8Array(QUOTA + 500));
    fake.behave({ stdout: "ran", writeBytes: 100 });
    expect((await run(caller)).isError).toBe(true);
    rmSync(join(conversation, "output/grown.bin"));
    fake.behave({ stdout: "ran", remove: "output/old.bin" });
    const cleaned = await run(caller);
    expect(cleaned.isError).toBeFalsy();
    expect(existsSync(join(conversation, "output/old.bin"))).toBe(false);
  });

  test.skipIf(root)("a folder that cannot be measured counts as over the quota", async () => {
    const caller = user();
    const conversation = await workspace(caller);
    fake.behave({ lockDir: "locked" });
    const r = await run(caller);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("cannot be measured");
    const next = await run(caller);
    expect(next.isError).toBe(true);
    expect(next.text).toContain("cannot be measured");
    chmodSync(join(conversation, "output/locked"), 0o700);
  });

  test.skipIf(root)("a repair run is not ended before it can restore an unreadable folder", async () => {
    const caller = user();
    const conversation = await workspace(caller);
    mkdirSync(join(conversation, "output/locked"), { mode: 0o000 });
    // Longer than a few measurements, so a run that is ended at the first one never repairs.
    fake.behave({ stdout: "repaired", unlockDir: "locked", sleepMs: 2000 });
    const r = await run(caller);
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain("repaired");
  }, 30_000);

  test.skipIf(root)("a run that makes the folder readable and leaves it over the quota is reported", async () => {
    const caller = user();
    const conversation = await workspace(caller);
    mkdirSync(join(conversation, "output/locked"), { mode: 0o000 });
    fake.behave({ stdout: "ran", writeBytes: QUOTA + 1, unlockDir: "locked" });
    const r = await run(caller);
    expect(r.text).toContain(`quota of ${QUOTA} bytes`);
  }, 30_000);

  test("a file that disappears while it is measured does not hide the others", async () => {
    const folder = mkdtempSync(join(dir, "churn-"));
    const stable = 200;
    for (let i = 0; i < stable; i++) writeFileSync(join(folder, `keep-${i}`), "x".repeat(100));
    let running = true;
    // Short-lived files all over the listing, while it is measured.
    const churn = Array.from({ length: 8 }, async (_, n) => {
      for (let i = 0; running; i++) {
        const path = join(folder, `${i % 10}-churn-${n}-${i % 50}`);
        await writeFile(path, "y");
        await unlink(path);
      }
    });
    const seen: number[] = [];
    for (let i = 0; i < 100; i++) seen.push((await usage(folder)).bytes);
    running = false;
    await Promise.all(churn);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(stable * 100);
  }, 60_000);

  test("small files count with the space they take", async () => {
    const folder = mkdtempSync(join(dir, "blocks-"));
    for (let i = 0; i < 10; i++) writeFileSync(join(folder, `f${i}`), "x");
    expect((await usage(folder)).bytes).toBeGreaterThanOrEqual(10 * 512);
  });

  test("many empty files end a run with the file message", async () => {
    fake.behave({ emptyFiles: MAX_FILES + 1, sleepMs: 20_000 });
    const before = kills();
    const started = Date.now();
    const r = await run(user());
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(kills()).toBeGreaterThan(before);
    expect(r.isError).toBe(true);
    expect(r.text).toContain(`limit of ${MAX_FILES} files`);
    expect(r.text).not.toContain("bytes");
  }, 30_000);

  test("too many files that are written before the first measurement are still reported", async () => {
    fake.behave({ stdout: "ran", emptyFiles: MAX_FILES + 1 });
    const r = await run(user());
    expect(r.isError).toBe(true);
    expect(r.text).toContain(`limit of ${MAX_FILES} files`);
  });

  test("a workspace that is over the file limit can delete files but not add them", async () => {
    const caller = user();
    const conversation = await workspace(caller);
    for (let i = 0; i < MAX_FILES + 10; i++) writeFileSync(join(conversation, `output/old-${i}`), "");
    fake.behave({ stdout: "ran", remove: "output/old-0" });
    const cleaned = await run(caller);
    expect(cleaned.isError).toBeFalsy();
    expect(existsSync(join(conversation, "output/old-0"))).toBe(false);
    fake.behave({ stdout: "ran", emptyFiles: 1 });
    expect((await run(caller)).text).toContain(`limit of ${MAX_FILES} files`);
  });

  test("the number of files counts files, folders and links", async () => {
    const folder = mkdtempSync(join(dir, "count-"));
    mkdirSync(join(folder, "sub"));
    writeFileSync(join(folder, "sub/a"), "");
    symlinkSync(join(folder, "sub/a"), join(folder, "link"));
    expect((await usage(folder)).files).toBe(3);
  });

  test("a link to a folder is counted and its target is never listed", async () => {
    const target = mkdtempSync(join(dir, "target-"));
    for (let i = 0; i < 5; i++) writeFileSync(join(target, `f${i}`), "x".repeat(1000));
    const folder = mkdtempSync(join(dir, "linked-"));
    symlinkSync(target, join(folder, "link"));
    expect(await usage(folder)).toEqual({ bytes: 0, files: 1 });
    expect(await usage(join(folder, "link"))).toEqual({ bytes: 0, files: 0 });
  });

  test("a measurement ends as soon as one value is above its stop", async () => {
    const folder = mkdtempSync(join(dir, "stop-"));
    mkdirSync(join(folder, "sub"));
    for (let i = 0; i < 100; i++) writeFileSync(join(folder, `sub/f${i}`), "x");
    expect((await usage(folder, { bytes: Infinity, files: 10 })).files).toBe(11);
    expect((await usage(folder, { bytes: 1, files: Infinity })).files).toBe(2);
    expect((await usage(folder)).files).toBe(101);
  });

  // Only Linux file systems take such names.
  test.skipIf(process.platform !== "linux")("entries whose names are not valid UTF-8 are measured", async () => {
    const folder = mkdtempSync(join(dir, "bytes-"));
    const bad = (parent: Buffer) => Buffer.concat([parent, Buffer.from("/n-"), Buffer.from([0xff])]);
    const sub = bad(Buffer.from(folder));
    mkdirSync(sub);
    writeFileSync(bad(sub), "x".repeat(20_000));
    const u = await usage(folder);
    expect(u.files).toBe(2);
    expect(u.bytes).toBeGreaterThanOrEqual(20_000);
  });

  test("a folder tree deeper than 100 levels cannot be measured", async () => {
    const folder = mkdtempSync(join(dir, "deep-"));
    const deepest = join(folder, ...Array(100).fill("d"));
    mkdirSync(deepest, { recursive: true });
    expect((await usage(folder)).files).toBe(100);
    mkdirSync(join(deepest, "d"));
    expect(await usage(folder)).toEqual({ bytes: Infinity, files: Infinity });
  });

  test("a job that grows past the quota fails with that reason", async () => {
    const caller = user();
    const dirs = await ensureWorkspace(cfg, caller);
    const store = new JobStore(join(dir, "jobs.db"), runTool, cfg);
    fake.behave({ writeBytes: QUOTA + 1, sleepMs: 20_000 });
    const { jobId } = store.start(caller, { kind: "code", argv: ["bun"], stdin: "x", dirs, teamDir: "" });
    let view = store.get(caller, jobId)!;
    for (let i = 0; i < 200 && (view.state === "queued" || view.state === "running"); i++) {
      await Bun.sleep(50);
      view = store.get(caller, jobId)!;
    }
    expect(view.state).toBe("failed");
    expect(view.reason).toContain("quota");
    await Bun.sleep(200);
    store.close();
  }, 30_000);
});
