import { callerPrincipal, requireTenantAccess } from "../access";
import { HttpError, jsonResponse } from "../http";
import { validAttachmentTurnId } from "../attachment-policy";
import type { GatewayState } from "../state";
import type { Ctx } from "./ctx";

/** Chat attachments API (design 2026-12-20-co-workspace-attachments-design).
 *
 *   POST   /tenants/:id/attachments?turnId=<client turn id>&name=<display name>
 *          raw request body streamed into a private staging file (limits enforced while
 *          reading; never trusts Content-Length or a filename as a path)
 *   DELETE /tenants/:id/attachments/:attachmentId?turnId=<client turn id>
 *
 * Attachment bytes reach the runtime through a read-only per-turn mount at /work/attachments
 * (see chat.ts / hermes.ts / docker-broker-policy.ts); files are removed after the turn. */
export async function handleAttachments(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path, url } = ctx;

  const uploadRoute = path.match(/^\/tenants\/([^/]+)\/attachments$/);
  if (req.method === "POST" && uploadRoute) {
    const rec = state.registry.get(decodeURIComponent(uploadRoute[1]));
    if (!rec) throw new HttpError(404, "tenant not found");
    // Authenticate/authorize BEFORE consuming any request body bytes.
    requireTenantAccess(state, req, rec);
    if (state.cfg.isolation === "docker" && state.cfg.dataVolume && !state.cfg.attachmentsVolume) {
      throw new HttpError(
        409,
        "attachments require CO_WORKSPACE_ATTACHMENTS_VOLUME in volume mode",
        "attachments_unavailable_volume_mode",
      );
    }
    const turnId = url.searchParams.get("turnId") ?? req.headers.get("x-attachment-turn") ?? "";
    if (!validAttachmentTurnId(turnId)) {
      throw new HttpError(400, "invalid or missing turnId", "invalid_attachment_turn");
    }
    const name = url.searchParams.get("name") ?? req.headers.get("x-attachment-name") ?? "file";
    if (!req.body) throw new HttpError(400, "attachment body is required");
    const principal = callerPrincipal(state, req) ?? "anonymous";
    const result = await state.attachments.add({ principal, tenantId: rec.tenantId, turnId }, req.body, name);
    return jsonResponse(result, 201);
  }

  const deleteRoute = path.match(/^\/tenants\/([^/]+)\/attachments\/([^/]+)$/);
  if (req.method === "DELETE" && deleteRoute) {
    const rec = state.registry.get(decodeURIComponent(deleteRoute[1]));
    if (!rec) throw new HttpError(404, "tenant not found");
    requireTenantAccess(state, req, rec);
    const turnId = url.searchParams.get("turnId") ?? req.headers.get("x-attachment-turn") ?? "";
    if (!validAttachmentTurnId(turnId)) {
      throw new HttpError(400, "invalid or missing turnId", "invalid_attachment_turn");
    }
    const principal = callerPrincipal(state, req) ?? "anonymous";
    const removed = await state.attachments.remove(
      { principal, tenantId: rec.tenantId, turnId },
      decodeURIComponent(deleteRoute[2]),
    );
    if (!removed) throw new HttpError(404, "attachment not found");
    return jsonResponse({ deleted: decodeURIComponent(deleteRoute[2]) });
  }

  return null;
}
