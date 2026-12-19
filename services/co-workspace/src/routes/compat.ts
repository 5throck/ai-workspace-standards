import { readKeysFile } from "../config";
import { requireAdminReauth } from "../access";
import { countTokensPayload, estimateTokens, parseAnthropicRequest } from "../anthropic";
import { parseChatRequest } from "../openai";
import { HttpError, jsonResponse, readJsonBody } from "../http";
import { callerPrincipal, isAdminCaller, resolveCallerKind, assertPrincipalQuota, assertQuota, captureStreamAuth, buildStreamGuard, requireAdminReady } from "../access";
import { effectivePolicyFor } from "../policy";
import { ensureReady, resolveLazyTenant } from "../lifecycle";
import { openaiChatResponse, anthropicChatResponse } from "../responses";
import type { GatewayState } from "../state";
import type { Ctx } from "./ctx";

export async function handleCompat(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  if (req.method === "POST" && path === "/v1/chat/completions") {
    const parsed = parseChatRequest(await readJsonBody(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    if (!state.cfg.variants.includes(parsed.req.model)) {
      throw new HttpError(404, `unknown model: ${parsed.req.model}`);
    }
    // Fix round 1 (review item 1): the authorization context is captured at REQUEST ENTRY
    // (before the lazy-provisioning await) and the guard is built AFTER ensureReady — a
    // session that died or an entitlement that moved during the await fails CLOSED.
    const streamAuth = captureStreamAuth(state, req);
    // parsed.req.user is intentionally ignored: tenant selection uses the authenticated principal.
    const { rec, promise } = resolveLazyTenant(state, req, parsed.req.model);
    const ready = await ensureReady(state, rec);
    assertQuota(state.cfg, ready, undefined, effectivePolicyFor(state, ready.ownerPrincipal ?? "anonymous"));
    assertPrincipalQuota(state, ready.ownerPrincipal ?? "anonymous");
    // D-S4: the turn is attributed to the authenticated caller (personal teams only on the wires — D-S9).
    const guard = buildStreamGuard(state, streamAuth, ready.tenantId);
    if (guard === null) throw new HttpError(401, "sign-in required"); // revoked during the await — no turn
    return await openaiChatResponse(
      state,
      ready,
      parsed.req.message,
      parsed.req.stream,
      promise ?? undefined,
      callerPrincipal(state, req) ?? "anonymous",
      undefined,
      resolveCallerKind(state, req, ready),
      guard,
    );
  }

  if (req.method === "POST" && path === "/v1/messages") {
    const parsed = parseAnthropicRequest(await readJsonBody(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    if (!state.cfg.variants.includes(parsed.req.model)) {
      throw new HttpError(404, `unknown model: ${parsed.req.model}`);
    }
    // Fix round 1 (review item 1): capture at entry, build after the await — fail closed.
    const streamAuth = captureStreamAuth(state, req);
    // parsed.req.user (metadata.user_id) is intentionally ignored for tenant selection.
    const { rec, promise } = resolveLazyTenant(state, req, parsed.req.model);
    if (promise) await promise;
    const ready = await ensureReady(state, rec);
    assertQuota(state.cfg, ready, undefined, effectivePolicyFor(state, ready.ownerPrincipal ?? "anonymous"));
    assertPrincipalQuota(state, ready.ownerPrincipal ?? "anonymous");
    const anthropicGuard = buildStreamGuard(state, streamAuth, ready.tenantId);
    if (anthropicGuard === null) throw new HttpError(401, "sign-in required"); // revoked during the await — no turn
    return await anthropicChatResponse(
      state,
      ready,
      parsed.req.message,
      parsed.req.stream,
      callerPrincipal(state, req) ?? "anonymous",
      undefined,
      resolveCallerKind(state, req, ready),
      anthropicGuard,
    );
  }

  // Phase 2 key rotation: re-read the key file and re-union with the process-immutable env
  // keys — rotation without restart, and a reload can never silently disable auth.
  // SEC-03: admin-only.
  if (req.method === "POST" && path === "/admin/reload") {
    requireAdminReady(state, req); // uniform gate (fix round 1 review item 4) — the central server gate already ran; this is defense in depth
    // session-hardening D4: key rotation is destructive-adjacent — re-present the password.
    await requireAdminReauth(state, req);
    const fileKeys = readKeysFile(state.cfg.apiKeysFile);
    const next = [...new Set([...state.cfg.apiKeysEnv, ...fileKeys])];
    if (next.length === 0 && state.cfg.apiKeys.length > 0) {
      throw new HttpError(400, "reload would disable auth (empty key pool) — rejected");
    }
    state.cfg.apiKeys = next;
    state.audit.record("admin", "keys.reload", undefined, `keyCount=${next.length}`);
    return jsonResponse({ reloaded: true, keyCount: next.length });
  }

  if (req.method === "POST" && path === "/v1/messages/count_tokens") {
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const estimate = estimateTokens(JSON.stringify(body.messages ?? ""));
    return jsonResponse(countTokensPayload(estimate));
  }

  return null;
}
