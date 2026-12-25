/** JSON-RPC over HTTP: `initialize`, `ping`, `tools/list`, `tools/call`, cancellation.
 * Plain JSON responses; no server-initiated stream. */
import { join } from "node:path";
import { openAudit, type Audit } from "./audit";
import type { WorkspaceConfig } from "./config";
import { identify, type Caller } from "./identity";
import { ToolError } from "./paths";

export interface ToolContext {
  caller: Caller;
  signal: AbortSignal;
}
export type ToolResult = { text: string; isError?: boolean; audit?: { hash?: string; exitCode?: number } };
export interface ToolDef {
  name: string;
  description: string;
  inputSchema: object;
  run(args: unknown, ctx: ToolContext): Promise<ToolResult>;
}

export const MAX_BODY_BYTES = 1024 * 1024;
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SESSION_RE = /^[A-Za-z0-9._-]{1,128}$/;

const rpc = (id: unknown, result: unknown, headers?: Record<string, string>) => Response.json({ jsonrpc: "2.0", id, result }, { headers });
const rpcError = (id: unknown, code: number, message: string, status = 200) =>
  Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { status });

/** null = above the cap. Counts while reading; the declared length is not trusted. */
async function readCapped(req: Request, cap: number): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > cap) return null;
  if (!req.body) return "";
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of req.body) {
    total += chunk.length;
    if (total > cap) return null;
    parts.push(chunk);
  }
  return Buffer.concat(parts).toString("utf8");
}

export function createHandler(
  cfg: WorkspaceConfig,
  tools: ToolDef[],
  audit: Audit = openAudit(join(cfg.dataDir, "workspace-server.db")),
): (req: Request) => Promise<Response> {
  // Running calls by (user, team, MCP session, request id). Request ids alone collide: two
  // conversations of one user both send id 3 on their own connections. A key holds a set, so a
  // reused id can never overwrite an entry.
  const running = new Map<string, Set<AbortController>>();
  const keyOf = (c: Caller, session: string, id: unknown) => JSON.stringify([c.userId, c.variant, session, id]);

  async function callTool(id: unknown, params: any, caller: Caller, session: string, req: Request): Promise<Response> {
    const started = Date.now();
    const name = typeof params?.name === "string" ? params.name : "";
    const finish = (r: ToolResult) => {
      audit.record({
        user: caller.userId,
        team: caller.variant,
        conversation: caller.conversationId,
        tool: name,
        hash: r.audit?.hash,
        exitCode: r.audit?.exitCode,
        durationMs: Date.now() - started,
        outputBytes: Buffer.byteLength(r.text),
      });
      return rpc(id, { content: [{ type: "text", text: r.text }], isError: r.isError === true });
    };
    const tool = tools.find((t) => t.name === name);
    if (!tool) return rpcError(id, -32602, "unknown tool");
    if (!caller.userId || !caller.conversationId) {
      return finish({ text: "The request carries no valid user and conversation. Nothing was run.", isError: true });
    }
    const controller = new AbortController();
    // Without a session id a cancel notification cannot be matched; closing the request still works.
    const key = session ? keyOf(caller, session, id) : "";
    if (key) running.set(key, (running.get(key) ?? new Set()).add(controller));
    try {
      return finish(await tool.run(params.arguments ?? {}, { caller, signal: AbortSignal.any([controller.signal, req.signal]) }));
    } catch (e) {
      if (e instanceof ToolError) return finish({ text: e.message, isError: true });
      console.error(`[workspace] tool ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
      return finish({ text: "The tool failed. The error was logged.", isError: true });
    } finally {
      const set = running.get(key);
      set?.delete(controller);
      if (set && set.size === 0) running.delete(key);
    }
  }

  return async (req) => {
    const caller = identify(req, cfg);
    if (caller instanceof Response) return caller;
    if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    const text = await readCapped(req, MAX_BODY_BYTES);
    if (text === null) return rpcError(null, -32600, "request body above 1 MiB", 413);
    let msg: any;
    try {
      msg = JSON.parse(text);
    } catch {
      return rpcError(null, -32700, "parse error", 400);
    }
    if (typeof msg !== "object" || msg === null || Array.isArray(msg) || typeof msg.method !== "string") {
      return rpcError(null, -32600, "invalid request", 400);
    }
    const header = req.headers.get("mcp-session-id") ?? "";
    const session = SESSION_RE.test(header) ? header : "";
    const { id, method, params } = msg;

    if (id === undefined) {
      if (method === "notifications/cancelled" && session && caller.userId) {
        for (const c of running.get(keyOf(caller, session, params?.requestId)) ?? []) c.abort();
      }
      return new Response(null, { status: 202 });
    }
    switch (method) {
      case "initialize": {
        const asked = params?.protocolVersion;
        // The session id is not a credential and is not stored: an id issued before a restart
        // stays usable, and there is nothing to cancel for it.
        return rpc(
          id,
          {
            protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: {} },
            serverInfo: { name: "co-workspace", version: "0.1.0" },
          },
          { "mcp-session-id": crypto.randomUUID() },
        );
      }
      case "ping":
        return rpc(id, {});
      case "tools/list":
        return rpc(id, { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case "tools/call":
        return callTool(id, params, caller, session, req);
      default:
        return rpcError(id, -32601, "method not found");
    }
  };
}
