/** The operator command that lists the conversation folders and removes one. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAudit } from "../../services/co-workspace/src/workspace/audit";
import { main } from "../../services/co-workspace/src/workspace/cleanup";
import { loadWorkspaceConfig, type WorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { ensureWorkspace, workspaceKey } from "../../services/co-workspace/src/workspace/paths";
import { fakeDocker } from "./co-workspace-ws-fake-docker";

const posix = process.platform !== "win32";
const user = { userId: "0123456789abcdef01234567", conversationId: "11111111-2222-4333-8444-555555555555", variant: "co-consult" };
const other = { ...user, conversationId: "22222222-2222-4333-8444-555555555555" };

describe.skipIf(!posix)("conversation folder cleanup", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cows-cleanup-")));
  const key = workspaceKey(user);
  let fake: ReturnType<typeof fakeDocker>;
  let env: Record<string, string>;
  let cfg: WorkspaceConfig;
  let folder: string;
  let shared: string;
  let sibling: string;

  beforeAll(() => {
    fake = fakeDocker();
    env = {
      WORKSPACE_SERVICE_TOKEN: "t".repeat(32), WORKSPACE_LINK_KEY: "k".repeat(32), WORKSPACE_DATA_DIR: join(dir, "data"),
      WORKSPACE_VARIANTS: "co-consult", WORKSPACE_DOCKER_BIN: fake.bin, WORKSPACE_INSTANCE_ID: "here",
    };
    cfg = loadWorkspaceConfig(env);
  });
  beforeEach(async () => {
    fake.behave({});
    const d = await ensureWorkspace(cfg, user);
    folder = d.conversation;
    shared = d.shared;
    sibling = (await ensureWorkspace(cfg, other)).conversation;
    writeFileSync(join(folder, "output/a.txt"), "a".repeat(5000));
    writeFileSync(join(shared, "kept.txt"), "kept");
    writeFileSync(join(sibling, "output/b.txt"), "b");
  });
  afterAll(() => {
    fake?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  const cleanup = async (...args: string[]) => {
    const lines: string[] = [];
    const code = await main(args, env, (line) => lines.push(line));
    return { code, out: lines.join("\n") };
  };

  test("list shows key, conversation, user, team, last recorded use and size", async () => {
    const audit = openAudit(join(dir, "data/workspace-server.db"));
    audit.record({ user: user.userId, team: user.variant, conversation: user.conversationId, tool: "list_files", durationMs: 1, outputBytes: 0 });
    const at = audit.rows().at(-1)!.at as string;
    audit.close();
    const r = await cleanup("list");
    expect(r.code).toBe(0);
    const line = r.out.split("\n").find((l) => l.includes(user.conversationId))!;
    for (const value of [key, user.userId, user.variant, at]) expect(line).toContain(value);
    expect(Number(line.split(/\s+/).at(-1))).toBeGreaterThanOrEqual(5000);
    // A folder that no tool call was recorded for is listed too.
    expect(r.out.split("\n").find((l) => l.includes(other.conversationId))).toContain(" - ");
  });

  test("list works before anything was recorded", async () => {
    rmSync(join(dir, "data/workspace-server.db"), { force: true });
    const r = await cleanup("list");
    expect(r.code).toBe(0);
    expect(r.out).toContain(user.conversationId);
    expect(existsSync(join(dir, "data/workspace-server.db"))).toBe(false);
  });

  test("remove without --apply removes nothing", async () => {
    const r = await cleanup("remove", key, user.conversationId);
    expect(r.code).toBe(0);
    expect(r.out).toContain("--apply");
    expect(existsSync(join(folder, "output/a.txt"))).toBe(true);
  });

  test("remove --apply removes exactly that folder", async () => {
    const outside = join(dir, "outside");
    writeFileSync(outside, "outside");
    symlinkSync(shared, join(folder, "output/to-shared"));
    symlinkSync(outside, join(folder, "output/to-outside"));
    const r = await cleanup("remove", key, user.conversationId, "--apply");
    expect(r.code).toBe(0);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(join(shared, "kept.txt"))).toBe(true);
    expect(existsSync(join(sibling, "output/b.txt"))).toBe(true);
    expect(existsSync(outside)).toBe(true);
    const ps = fake.calls().filter((c) => c.argv[0] === "ps").at(-1)!.argv;
    for (const label of ["co-workspace.tool=1", "co-workspace.instance=here", `co-workspace.workspace=${key}`]) expect(ps).toContain(`label=${label}`);
  });

  test.each([
    ["../..", user.conversationId], [key, ".."], [key, "shared"], ["shared", user.conversationId], [key, `${user.conversationId}/..`],
  ])("ids %s %s are refused", async (k, conversation) => {
    expect((await cleanup("remove", k, conversation, "--apply")).code).toBe(2);
    expect(existsSync(folder)).toBe(true);
  });

  test("a folder that is a link is not removed", async () => {
    const linked = "33333333-2222-4333-8444-555555555555";
    symlinkSync(sibling, join(folder, "..", linked));
    expect((await cleanup("remove", key, linked, "--apply")).code).toBe(1);
    expect(existsSync(join(sibling, "output/b.txt"))).toBe(true);
    rmSync(join(folder, "..", linked));
  });

  test("a folder that does not exist is refused", async () => {
    expect((await cleanup("remove", key, "44444444-2222-4333-8444-555555555555", "--apply")).code).toBe(1);
  });

  test.each([
    [{ psIds: "0123456789ab\n" }, "a tool container"],
    [{ psExit: 1 }, "cannot be checked"],
  ])("nothing is removed when %p", async (behavior, message) => {
    fake.behave(behavior);
    const r = await cleanup("remove", key, user.conversationId, "--apply");
    expect(r.code).toBe(1);
    expect(r.out).toContain(message);
    expect(existsSync(join(folder, "output/a.txt"))).toBe(true);
  });

  test("the running containers are checked after the folder was measured, right before it is removed", async () => {
    // What appears during the check is not part of the size that was measured before it.
    fake.behave({ psWrite: join(folder, "output/late.bin") });
    const r = await cleanup("remove", key, user.conversationId, "--apply");
    expect(r.code).toBe(0);
    expect(Number(r.out.match(/\((\d+) bytes\)/)![1])).toBeLessThan(100_000);
  });

  test.skipIf(process.getuid?.() === 0)("a folder that cannot be removed ends with a refusal", async () => {
    const locked = join(folder, "output");
    chmodSync(locked, 0o500);
    try {
      const r = await cleanup("remove", key, user.conversationId, "--apply");
      expect(r.code).toBe(1);
      expect(r.out).toContain("refused");
    } finally {
      chmodSync(locked, 0o700);
    }
  });

  test.each([[[]], [["remove"]], [["list", "x"]], [["remove", key, user.conversationId, "--force"]]])("bad arguments %p end with 2", async (args) => {
    expect((await cleanup(...args)).code).toBe(2);
  });
});
