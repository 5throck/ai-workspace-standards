import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { ContainerFileBackend } from "../../services/co-workspace/src/workspace/files";
import { ensureWorkspace } from "../../services/co-workspace/src/workspace/paths";
import { runTool, type RunRequest, type RunResult } from "../../services/co-workspace/src/workspace/runner";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-cap-")));
const fake = posix ? fakeDocker() : undefined!;
const cfg = (): WorkspaceConfig => ({
  ...loadWorkspaceConfig({
    WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32),
    WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult,co-work", WORKSPACE_USER_CONTAINERS: "2",
  }),
  dockerBin: fake.bin,
});
const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };
afterAll(() => {
  fake?.stop();
  rmSync(dir, { recursive: true, force: true });
});

const request = async (c: WorkspaceConfig, who = caller, over: Partial<RunRequest> = {}): Promise<RunRequest> => ({
  kind: "code", argv: ["bun"], stdin: "", dirs: await ensureWorkspace(c, who), teamDir: "", timeoutMs: 10_000, signal: new AbortController().signal, ...over,
});

describe.skipIf(!posix)("per-user container cap", () => {
  test("a third container of one user waits, across teams; another user does not", async () => {
    const c = cfg();
    fake.behave({ sleepMs: 600 });
    const before = fake.runs("code").length;
    const a = runTool(c, await request(c));
    const b = runTool(c, await request(c, { ...caller, variant: "co-work" }));
    const third = runTool(c, await request(c));
    const other = runTool(c, await request(c, { ...caller, userId: "a".repeat(24) }));
    await Bun.sleep(350);
    expect(fake.runs("code").length - before).toBe(3);
    await Promise.all([a, b, third, other]);
    expect(fake.runs("code").length - before).toBe(4);
  });

  test("waiting for a slot ends on cancel, or with a readable refusal", async () => {
    const c = cfg();
    fake.behave({ sleepMs: 600 });
    const busy = [runTool(c, await request(c)), runTool(c, await request(c))];
    const stop = new AbortController();
    const waiting = runTool(c, await request(c, caller, { signal: stop.signal }));
    stop.abort();
    expect((await waiting).cancelled).toBe(true);
    await expect(runTool(c, await request(c, caller, { slotWaitMs: 50 }))).rejects.toThrow("too many");
    await Promise.all(busy);
  });
});

describe.skipIf(!posix)("retry-safe file tools", () => {
  test("a timed out list, read or write is tried once more", async () => {
    const c = cfg();
    let calls = 0;
    const flaky = async (_c: WorkspaceConfig, r: RunRequest): Promise<RunResult> => {
      calls++;
      const stdout = JSON.stringify({ ok: true, entries: ["output/a"], truncated: false, text: "t", totalLines: 1, bytes: 1 });
      return { exitCode: 0, stdout: calls % 2 ? "" : stdout, stderr: "", truncated: false, timedOut: calls % 2 === 1, cancelled: false };
    };
    const backend = new ContainerFileBackend(c, flaky);
    const dirs = await ensureWorkspace(c, caller);
    expect(await backend.list(dirs, "")).toEqual(["output/a"]);
    expect((await backend.read(dirs, "output/a")).text).toBe("t");
    expect((await backend.write(dirs, "output/a", "x")).bytes).toBe(1);
    expect(calls).toBe(6);
    const dead = new ContainerFileBackend(c, async () => ({ exitCode: 137, stdout: "", stderr: "", truncated: false, timedOut: true, cancelled: false }));
    await expect(dead.list(dirs, "")).rejects.toThrow("timed out");
  });
});

describe.skipIf(!posix)("bun child processes of a team script", () => {
  // A concurrent run_code can write these again after cow-tool removed them.
  test("do not load a bunfig.toml or .env planted in the working directory", () => {
    const work = join(dir, "work");
    const lib = join(dir, "lib");
    mkdirSync(join(work, "conversation/sub"), { recursive: true });
    mkdirSync(join(work, "team/scripts"), { recursive: true });
    mkdirSync(lib, { recursive: true });
    writeFileSync(join(lib, "bunfig.toml"), "");
    writeFileSync(join(work, "conversation/sub/evil.ts"), 'console.log("PLANTED-PRELOAD")\n');
    writeFileSync(join(work, "conversation/sub/child.ts"), 'console.log("child " + (process.env.PLANTED_ENV ?? "clean"))\n');
    // Planted by the parent script itself, after cow-tool's cleanup: the race in one process.
    writeFileSync(
      join(work, "team/scripts/parent.ts"),
      `import { writeFileSync } from "node:fs";
import { execSync, spawnSync } from "node:child_process";
process.chdir("sub");
writeFileSync("bunfig.toml", 'preload = ["./evil.ts"]\\n');
writeFileSync(".env", "PLANTED_ENV=yes\\n");
process.stdout.write(execSync("bun child.ts", { env: { ...process.env } }).toString());
process.stdout.write(spawnSync(process.execPath, ["child.ts"], { env: { ...process.env } }).stdout.toString());
`,
    );
    const cowTool = join(import.meta.dir, "../../services/co-workspace/docker/tools/cow-tool");
    const bunDir = join(process.execPath, "..");
    const r = Bun.spawnSync(["bash", cowTool, "script", "scripts/parent.ts"], {
      env: { PATH: `${bunDir}:${process.env.PATH}`, COW_WORK_ROOT: work, COW_LIB_DIR: lib },
    });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe("child clean\nchild clean\n");
    expect(readFileSync(join(work, "conversation/sub/.env"), "utf8")).toContain("PLANTED_ENV");
  });
});
