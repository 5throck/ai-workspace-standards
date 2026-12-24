import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { ensureWorkspace, parseToolPath, workspaceKey } from "../../services/co-workspace/src/workspace/paths";

// The server runs in a Linux container and refuses a data path with ':', so a Windows drive path.
const posix = process.platform !== "win32";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-paths-")));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const cfg = posix ? loadWorkspaceConfig({
  WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32), WORKSPACE_DATA_DIR: join(dir, "data"), WORKSPACE_VARIANTS: "co-consult",
}) : undefined!;
const caller = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };

describe.skipIf(!posix)("workspace keys", () => {
  test("16 hex of the documented input; users and variants get different keys", () => {
    const k = workspaceKey(caller);
    expect(k).toBe(new Bun.CryptoHasher("sha256").update(`user\0${caller.userId}\0co-consult`).digest("hex").slice(0, 16));
    expect(workspaceKey({ ...caller, userId: "76543210fedcba9876543210" })).not.toBe(k);
    expect(workspaceKey({ ...caller, variant: "co-work" })).not.toBe(k);
    expect(workspaceKey({ ...caller, conversationId: "22222222-2222-4333-8444-555555555555" })).toBe(k);
  });

  test("folders are private, and a symlink left by a script is never followed", async () => {
    const d = await ensureWorkspace(cfg, caller);
    expect(d.conversation).toBe(join(cfg.dataDir, "workspaces", d.key, "conversations", caller.conversationId));
    for (const p of [d.shared, d.conversation, join(d.conversation, "inputs"), join(d.conversation, "output")]) {
      expect(statSync(p).mode & 0o777).toBe(0o700);
    }
    const outside = join(dir, "outside");
    mkdirSync(outside);
    chmodSync(outside, 0o755);
    rmSync(join(d.conversation, "output"), { recursive: true });
    symlinkSync(outside, join(d.conversation, "output"));
    await ensureWorkspace(cfg, caller);
    expect(statSync(outside).mode & 0o777).toBe(0o755);
    expect(lstatSync(join(d.conversation, "output")).isDirectory()).toBe(true);
  });
});

describe("tool paths", () => {
  test("accepted roots, with Korean names, spaces and quotes unchanged", () => {
    const name = `보고서 "최종" 1'.md`;
    expect(parseToolPath(`output/${name}`, "write")).toEqual({ root: "conversation", rel: `output/${name}` });
    expect(parseToolPath("shared/a/b.txt", "write")).toEqual({ root: "shared", rel: "a/b.txt" });
    expect(parseToolPath("inputs/x.csv", "read")).toEqual({ root: "conversation", rel: "inputs/x.csv" });
    expect(parseToolPath("team/scripts/a.ts", "read")).toEqual({ root: "team", rel: "scripts/a.ts" });
    expect(parseToolPath("shared", "read")).toEqual({ root: "shared", rel: "" });
  });
  const bad = [
    "", "/etc/passwd", "output/../x", "../x", "output/./x", "output//x", "output/x/", "output\\x", "output/a\0b", "output/a\nb",
    "scripts/a.ts", "conversation/output/x", ".env", "output/.env", "output/.ENV", "shared/.env.local", "output/key.pem",
    "shared/.git/config", "output/.cow-tmp-1", `output/${"a".repeat(256)}`, 42, undefined,
  ];
  test("traversal, odd characters and denied names are refused", () => {
    for (const p of bad) expect(() => parseToolPath(p, "read")).toThrow();
  });
  test("writes go to a file under output/ or shared/ only", () => {
    for (const p of ["team/a", "inputs/a", "output", "shared", "inputs"]) expect(() => parseToolPath(p, "write")).toThrow();
  });
});
