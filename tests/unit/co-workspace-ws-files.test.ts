import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import type { Caller } from "../../services/co-workspace/src/workspace/identity";
import { ensureWorkspace } from "../../services/co-workspace/src/workspace/paths";
import { usage } from "../../services/co-workspace/src/workspace/quota";
import { createTools } from "../../services/co-workspace/src/workspace/tools";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

// The server runs in a Linux container and refuses a data path with ':', so a Windows drive path.
const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-files-")));
const fake = posix ? fakeDocker() : undefined;
afterAll(() => {
  fake?.stop();
  rmSync(dir, { recursive: true, force: true });
});
let cfg: WorkspaceConfig;
beforeAll(() => {
  if (!posix) return;
  cfg = {
    ...loadWorkspaceConfig({
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32), WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult",
    }),
    dockerBin: fake?.bin ?? "docker",
  };
});

const alice: Caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };
const alice2: Caller = { ...alice, conversationId: "22222222-2222-4333-8444-555555555555" };
const bob: Caller = { ...alice, userId: "76543210fedcba9876543210" };
const call = async (name: string, args: unknown, caller = alice, c = cfg) =>
  createTools(c).find((t) => t.name === name)!.run(args, { caller, signal: new AbortController().signal });

describe.skipIf(!posix)("file tools through a container", () => {
  test("write, list and read keep a Korean name with spaces and quotes", async () => {
    const path = `output/보고서 "v1" 최종.md`;
    expect((await call("write_file", { path, content: "a\nb\nc\n" })).isError).toBeFalsy();
    expect((await call("list_files", {})).text.split("\n")).toContain(path);
    expect((await call("read_file", { path })).text).toContain("a\nb\nc");
    const range = await call("read_file", { path, from: 2, to: 2 });
    expect(range.text).toContain("lines 2-2 of 3");
    expect(range.text.endsWith("\nb")).toBe(true);
  });

  test("every file call runs a container with no network and no environment", () => {
    const argv = fake!.runs("fs")[0].argv;
    expect(argv).toContain("--read-only");
    expect(argv[argv.indexOf("--network") + 1]).toBe("none");
    expect(argv).not.toContain("-e");
    expect(argv).not.toContain("--env");
  });

  test("a listing never shows another conversation or another user", async () => {
    await call("write_file", { path: "output/mine.txt", content: "1" });
    await call("write_file", { path: "shared/common.txt", content: "2" });
    const other = (await call("list_files", {}, alice2)).text;
    expect(other).toContain("shared/common.txt");
    expect(other).not.toContain("mine.txt");
    const stranger = (await call("list_files", {}, bob)).text;
    expect(stranger).not.toContain("common.txt");
    expect((await call("read_file", { path: "output/mine.txt" }, alice2)).isError).toBe(true);
  });

  test("a read above 256 KiB asks for a range", async () => {
    const d = await ensureWorkspace(cfg, alice);
    writeFileSync(join(d.conversation, "output/big.txt"), "0123456789\n".repeat(30_000));
    const whole = await call("read_file", { path: "output/big.txt" });
    expect(whole.isError).toBe(true);
    expect(whole.text).toContain("range");
    const part = await call("read_file", { path: "output/big.txt", from: 1, to: 3 });
    expect(part.text).toContain("lines 1-3 of 30000");
  });

  test("a symlink to another workspace is refused for read, write and list", async () => {
    const d = await ensureWorkspace(cfg, alice);
    const theirs = await ensureWorkspace(cfg, bob);
    writeFileSync(join(theirs.shared, "private.txt"), "bob-data");
    symlinkSync(join(theirs.shared, "private.txt"), join(d.conversation, "output/link.txt"));
    symlinkSync(theirs.shared, join(d.shared, "linkdir"));
    for (const path of ["output/link.txt", "shared/linkdir/private.txt"]) {
      const r = await call("read_file", { path });
      expect(r.isError).toBe(true);
      expect(r.text).not.toContain("bob-data");
      expect((await call("write_file", { path, content: "x" })).isError).toBe(true);
    }
    expect((await call("list_files", {})).text).not.toContain("private.txt");
    expect(readFileSync(join(theirs.shared, "private.txt"), "utf8")).toBe("bob-data");
  });

  test("ten concurrent writes leave one complete version", async () => {
    const versions = Array.from({ length: 10 }, (_, i) => `${i}`.repeat(50_000));
    await Promise.all(versions.map((content) => call("write_file", { path: "output/race.txt", content })));
    const d = await ensureWorkspace(cfg, alice);
    expect(versions).toContain(readFileSync(join(d.conversation, "output/race.txt"), "utf8"));
    expect(readdirSync(join(d.conversation, "output")).filter((n) => n.startsWith(".cow-tmp-"))).toEqual([]);
  });

  test("a write above the workspace quota is refused", async () => {
    const small = { ...cfg, quotaBytes: 100 };
    const carol = { ...alice, userId: "aaaaaaaaaaaaaaaaaaaaaaaa" };
    expect((await call("write_file", { path: "output/a", content: "x".repeat(80) }, carol, small)).isError).toBeFalsy();
    const r = await call("write_file", { path: "shared/b", content: "x".repeat(40) }, carol, small);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("quota");
    // Replacing a file counts only the difference.
    expect((await call("write_file", { path: "output/a", content: "y".repeat(90) }, carol, small)).isError).toBeFalsy();
  });

  test("a new file above the file limit is refused, a replacement is not", async () => {
    const dave = { ...alice, userId: "bbbbbbbbbbbbbbbbbbbbbbbb" };
    // The folders of a new workspace count too.
    const d = await ensureWorkspace(cfg, dave);
    const small = { ...cfg, maxFiles: (await usage(join(d.shared, ".."))).files + 1 };
    expect((await call("write_file", { path: "output/a", content: "1" }, dave, small)).isError).toBeFalsy();
    const r = await call("write_file", { path: "output/b", content: "2" }, dave, small);
    expect(r.isError).toBe(true);
    expect(r.text).toContain(`limit of ${small.maxFiles} files`);
    expect((await call("write_file", { path: "output/a", content: "3" }, dave, small)).isError).toBeFalsy();
  });

  test("folders that a write creates count as new entries", async () => {
    const erin = { ...alice, userId: "cccccccccccccccccccccccc" };
    const d = await ensureWorkspace(cfg, erin);
    const before = (await usage(join(d.shared, ".."))).files;
    const r = await call("write_file", { path: "output/x/y/z.txt", content: "1" }, erin, { ...cfg, maxFiles: before + 2 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("files and folders");
    expect((await call("write_file", { path: "output/x/y/z.txt", content: "1" }, erin, { ...cfg, maxFiles: before + 3 })).isError).toBeFalsy();
  });

  test("a write path has at most 32 parts, and a refused one blocks nothing", async () => {
    const frank = { ...alice, userId: "dddddddddddddddddddddddd" };
    const r = await call("write_file", { path: `output/${"d/".repeat(120)}x`, content: "1" }, frank);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("32");
    expect((await call("write_file", { path: `output/${"d/".repeat(31)}x`, content: "1" }, frank)).isError).toBe(true);
    expect((await call("write_file", { path: `output/${"d/".repeat(30)}x`, content: "1" }, frank)).isError).toBeFalsy();
    expect((await call("write_file", { path: "output/after", content: "1" }, frank)).isError).toBeFalsy();
  });

  test("the file limit is 20,000 unless it is set", () => {
    expect(cfg.maxFiles).toBe(20_000);
  });

  test("team files are readable and never writable", async () => {
    const hash = "a".repeat(64);
    const team = join(cfg.dataDir, "teams/co-consult", hash);
    mkdirSync(join(team, "scripts"), { recursive: true });
    writeFileSync(join(team, "scripts/x.ts"), "// team");
    writeFileSync(join(team, "manifest.json"), JSON.stringify({ variant: "co-consult", bundleHash: hash, files: {} }));
    writeFileSync(join(cfg.dataDir, "teams/co-consult/current"), hash + "\n");
    expect((await call("read_file", { path: "team/scripts/x.ts" })).text).toContain("// team");
    expect((await call("write_file", { path: "team/scripts/x.ts", content: "x" })).isError).toBe(true);
    expect(fake!.runs("fs").at(-1)!.argv).toContain(`${team}:/work/team:ro`);
  });
});
