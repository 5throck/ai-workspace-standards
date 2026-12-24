import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAudit } from "../../services/co-workspace/src/workspace/audit";
import { loadWorkspaceConfig } from "../../services/co-workspace/src/workspace/config";
import { createHandler, type ToolDef } from "../../services/co-workspace/src/workspace/mcp";

// The server runs in a Linux container and refuses a data path with ':', so a Windows drive path.
const posix = process.platform !== "win32";
const dir = mkdtempSync(join(tmpdir(), "cows-mcp-"));
// Windows cannot delete an open database, so close it before the folder goes.
afterAll(() => {
  audit?.close();
  rmSync(dir, { recursive: true, force: true });
});
const TOKEN = "t".repeat(32);
const cfg = posix ? loadWorkspaceConfig({
  WORKSPACE_SERVICE_TOKEN: TOKEN, WORKSPACE_LINK_KEY: "k".repeat(32), WORKSPACE_DATA_DIR: dir, WORKSPACE_VARIANTS: "co-consult",
}) : undefined!;
const USER = "0123456789abcdef01234567";
const OTHER = "76543210fedcba9876543210";
const CONV = "11111111-2222-4333-8444-555555555555";

let ran: Array<{ tool: string; userId: string; args: unknown }> = [];
const waiting: Array<{ signal: AbortSignal; release: () => void }> = [];
const tools: ToolDef[] = [
  {
    name: "echo", description: "d", inputSchema: { type: "object" },
    async run(args, ctx) {
      ran.push({ tool: "echo", userId: ctx.caller.userId, args });
      return { text: "ok", audit: { hash: "h1", exitCode: 0 } };
    },
  },
  {
    name: "wait", description: "d", inputSchema: { type: "object" },
    run(_args, ctx) {
      return new Promise((resolve) => {
        const release = () => resolve({ text: ctx.signal.aborted ? "aborted" : "done" });
        ctx.signal.addEventListener("abort", release);
        waiting.push({ signal: ctx.signal, release });
      });
    },
  },
  {
    name: "boom", description: "d", inputSchema: { type: "object" },
    async run() {
      throw new Error("ENOENT /srv/secret/host/path");
    },
  },
];
const audit = posix ? openAudit(join(dir, "workspace-server.db")) : undefined!;
const handle = posix ? createHandler(cfg, tools, audit) : undefined!;

const post = (body: unknown, headers: Record<string, string> = {}, raw?: string) =>
  handle(new Request("http://ws/mcp/co-consult", {
    method: "POST",
    headers: { "x-ws-token": TOKEN, "x-user-id": USER, "x-conversation-id": CONV, "content-type": "application/json", ...headers },
    body: raw ?? JSON.stringify(body),
  }));
const call = (name: string, args: unknown = {}, id: unknown = 3) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
const result = async (r: Response) => ((await r.json()) as any).result;

describe.skipIf(!posix)("MCP endpoint", () => {
  test("initialize issues a session id; ping and tools/list need no identity", async () => {
    const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, { "x-user-id": "", "x-conversation-id": "" });
    expect(init.headers.get("mcp-session-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect((await result(init)).protocolVersion).toBe("2025-03-26");
    expect((await result(await post({ jsonrpc: "2.0", id: 2, method: "ping" }))).constructor).toBe(Object);
    const listed = await result(await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "x-conversation-id": "" }));
    expect(listed.tools.map((t: any) => t.name)).toEqual(["echo", "wait", "boom"]);
  });

  test("tools/call without a valid user or conversation id runs nothing", async () => {
    ran = [];
    for (const headers of [{ "x-user-id": "bad" }, { "x-conversation-id": "" }, { "x-conversation-id": "nope" }]) {
      expect((await result(await post(call("echo"), headers))).isError).toBe(true);
    }
    expect(ran).toEqual([]);
  });

  test("a user id in tool arguments is ignored", async () => {
    ran = [];
    await post(call("echo", { userId: OTHER }));
    expect(ran[0].userId).toBe(USER);
  });

  test("a wrong token, a GET, an unknown method and a batch are refused", async () => {
    expect((await post(call("echo"), { "x-ws-token": "x".repeat(32) })).status).toBe(401);
    expect((await handle(new Request("http://ws/mcp/co-consult", { headers: { "x-ws-token": TOKEN } }))).status).toBe(405);
    expect(((await (await post({ jsonrpc: "2.0", id: 1, method: "resources/list" })).json()) as any).error.code).toBe(-32601);
    expect((await post([call("echo")])).status).toBe(400);
    expect((await post(null, {}, "{")).status).toBe(400);
  });

  test("a body above 1 MiB gives 413", async () => {
    expect((await post(call("echo", { x: "a".repeat(1024 * 1024) }))).status).toBe(413);
  });

  test("an unexpected error returns generic text without a stack or host path", async () => {
    const errors = console.error;
    console.error = () => {};
    try {
      const r = await result(await post(call("boom")));
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r)).not.toMatch(/srv|ENOENT| at /);
    } finally {
      console.error = errors;
    }
  });

  test("an audit row holds the call facts and no content", async () => {
    await post(call("echo", { content: "TOPSECRET-CONTENT", code: "TOPSECRET-CODE" }));
    const rows = audit.rows();
    const row = rows.at(-1)!;
    expect(row).toMatchObject({ user: USER, team: "co-consult", conversation: CONV, tool: "echo", hash: "h1", exit_code: 0, output_bytes: 2 });
    expect(typeof row.duration_ms).toBe("number");
    expect(JSON.stringify(rows)).not.toContain("TOPSECRET");
  });
});

describe.skipIf(!posix)("cancellation is matched on user, session and request id", () => {
  const cancel = (requestId: unknown, headers: Record<string, string>) =>
    post({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId, reason: "AbortError" } }, headers);
  const startWait = async (headers: Record<string, string>, id: unknown = 3) => {
    const before = waiting.length;
    const response = post(call("wait", {}, id), headers);
    while (waiting.length === before) await Bun.sleep(5);
    return { response, ...waiting[before] };
  };

  test("same user, two connections, same request id: only the intended call stops", async () => {
    const a = await startWait({ "mcp-session-id": "session-a" });
    const b = await startWait({ "mcp-session-id": "session-b", "x-conversation-id": "22222222-2222-4333-8444-555555555555" });
    expect((await cancel(3, { "mcp-session-id": "session-a" })).status).toBe(202);
    expect(a.signal.aborted).toBe(true);
    expect(b.signal.aborted).toBe(false);
    b.release();
    expect((await result(await b.response)).content[0].text).toBe("done");
    expect((await result(await a.response)).content[0].text).toBe("aborted");
  });

  test("another user, another request id, another id type or no session stops nothing", async () => {
    const a = await startWait({ "mcp-session-id": "session-a" });
    await cancel(3, { "mcp-session-id": "session-a", "x-user-id": OTHER });
    await cancel(4, { "mcp-session-id": "session-a" });
    await cancel("3", { "mcp-session-id": "session-a" });
    await cancel(3, {});
    expect(a.signal.aborted).toBe(false);
    a.release();
    await a.response;
  });

  test("a reused key never overwrites: one cancel stops both calls under it", async () => {
    const a = await startWait({ "mcp-session-id": "session-z" }, 9);
    const b = await startWait({ "mcp-session-id": "session-z" }, 9);
    await cancel(9, { "mcp-session-id": "session-z" });
    expect([a.signal.aborted, b.signal.aborted]).toEqual([true, true]);
  });

  test("closing the request aborts the call", async () => {
    const ctl = new AbortController();
    const before = waiting.length;
    const response = handle(new Request("http://ws/mcp/co-consult", {
      method: "POST", signal: ctl.signal,
      headers: { "x-ws-token": TOKEN, "x-user-id": USER, "x-conversation-id": CONV },
      body: JSON.stringify(call("wait", {}, 11)),
    }));
    while (waiting.length === before) await Bun.sleep(5);
    ctl.abort();
    await response;
    expect(waiting[before].signal.aborted).toBe(true);
  });
});
