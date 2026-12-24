/** Who is calling: the service token first, then the identity headers that LibreChat fills.
 * The team comes from the URL path, never from a tool argument. */
import { constantTimeEquals } from "../auth";
import type { WorkspaceConfig } from "./config";

export interface Caller {
  userId: string;
  conversationId: string;
  variant: string;
}

export const USER_ID_RE = /^[0-9a-f]{24}$/;
export const CONVERSATION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** A malformed user or conversation id becomes "". `tools/call` refuses an empty one; the
 * handshake and `tools/list` need neither. */
export function identify(req: Request, cfg: WorkspaceConfig): Caller | Response {
  const token = req.headers.get("x-ws-token") ?? "";
  if (!token || !constantTimeEquals(token, cfg.serviceToken)) return fail(401, "unauthorized");
  const variant = new URL(req.url).pathname.match(/^\/mcp\/([^/]+)$/)?.[1];
  if (!variant || !cfg.variants.includes(variant)) return fail(404, "unknown team");
  const user = req.headers.get("x-user-id") ?? "";
  const conversation = req.headers.get("x-conversation-id") ?? "";
  return {
    userId: USER_ID_RE.test(user) ? user : "",
    conversationId: CONVERSATION_ID_RE.test(conversation) ? conversation : "",
    variant,
  };
}
