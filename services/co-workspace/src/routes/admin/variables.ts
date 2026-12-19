/**
 * Admin variable console routes (design 2026-12-19 co-workspace environment variables §1,
 * §4, §5): metadata only, never values of either kind. Reads require a password-set admin;
 * platform writes additionally require the admin password re-confirmation header.
 */

import { requireAdminReady, requireAdminReauth } from "../../access";
import { auditSafeEnvName } from "../../env-names";
import { HttpError, jsonResponse, readJsonBody } from "../../http";
import type { GatewayState } from "../../state";
import type { StoredVariableRow } from "../../variable-store";
import { toVariableMetadata } from "../../variable-store";
import type { Ctx } from "../ctx";
import { purgeTenantTranscripts, TranscriptPurgeError } from "../../variable-purge";
import {
  applyWriteBody,
  assertVariablesEnabled,
  buildVariableHistoryResponse,
  checkVariableRateLimit,
  decodeVariablePathSegment,
  parseRequiredVersion,
  parseVariableRollbackBody,
  parseVariableWriteBody,
  publicVariableRollbackResult,
  publicVariableWriteResult,
  requireVariablesCsrf,
} from "../variables";

function metadataOnly(rows: StoredVariableRow[]) {
  // Metadata includes size buckets for secrets and never carries a value or exact value_bytes.
  return rows.map((row) => toVariableMetadata(row));
}

function namesOf(meta: Array<{ name: string }>): string {
  return meta.map((m) => m.name).join(",");
}

/** Admin platform writes: password-set admin + x-admin-password re-confirmation; refusals audit. */
async function requirePlatformWriter(
  state: GatewayState,
  req: Request,
  ctx: Ctx,
  name: string,
): Promise<ReturnType<typeof requireAdminReady>> {
  let caller: ReturnType<typeof requireAdminReady>;
  try {
    caller = requireAdminReady(state, req);
    await requireAdminReauth(state, req);
  } catch (err) {
    if (ctx.sessionUser && err instanceof HttpError && err.status === 403) {
      state.audit.record(
        ctx.sessionUser.principal,
        "variable.write.refused",
        "platform:",
        `name=${auditSafeEnvName(name)} reason=forbidden`,
      );
    }
    throw err;
  }
  return caller;
}

export async function handleAdminVariables(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path, url } = ctx;
  const platformItem = path.match(/^\/admin\/variables\/platform\/([^/]+)$/);
  const platformItemAction = path.match(/^\/admin\/variables\/platform\/([^/]+)\/(history|rollback)$/);
  const isKnown =
    path === "/admin/variables" ||
    path === "/admin/variables/platform" ||
    path === "/admin/variables/status" ||
    path === "/admin/variables/transcript-purge" ||
    path === "/admin/variables/purge-sealed" ||
    path === "/admin/variables/rewrap" ||
    Boolean(platformItem) ||
    Boolean(platformItemAction);
  if (!isKnown) return null;

  assertVariablesEnabled(state);
  if (req.method !== "GET" && req.method !== "HEAD") requireVariablesCsrf(req);
  if (!ctx.sessionUser) {
    throw new HttpError(403, "variables API requires a browser session", "session_required");
  }

  if (req.method === "GET" && path === "/admin/variables/platform") {
    const caller = requireAdminReady(state, req);
    const rows = state.variables.listRows("platform", "");
    const metadata = metadataOnly(rows);
    state.audit.record(
      caller.principal,
      "variable.admin.read",
      "platform:",
      `scope=platform count=${metadata.length} names=${namesOf(metadata)}`,
    );
    return jsonResponse({ variables: metadata });
  }

  if (req.method === "POST" && path === "/admin/variables/transcript-purge") {
    const caller = requireAdminReady(state, req);
    await requireAdminReauth(state, req);
    if (!state.variablesTranscriptPurgeLimiter.allow(caller.principal)) {
      throw new HttpError(429, "transcript purge rate limit exceeded", "rate_limited");
    }
    const rawTenant = url.searchParams.get("tenant");
    const tenantId = rawTenant?.trim() ?? "";
    if (!tenantId) throw new HttpError(400, "tenant query parameter is required", "invalid_request");
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
    try {
      const result = await purgeTenantTranscripts(state, rec, caller.principal);
      return jsonResponse({
        ok: true,
        tenantId: result.tenantId,
        deleted: result.deleted,
        runtimes: result.runtimes,
      });
    } catch (err) {
      if (err instanceof TranscriptPurgeError) {
        return jsonResponse(
          { error: err.message, code: err.code, deleted: err.deleted },
          err.status,
        );
      }
      throw err;
    }
  }

  if (req.method === "POST" && path === "/admin/variables/rewrap") {
    const caller = requireAdminReady(state, req);
    await requireAdminReauth(state, req);
    const result = state.variables.rewrapVariableKeys({ actor: caller.principal });
    return jsonResponse({
      activeVersion: result.activeVersion,
      rewrapped: result.rewrapped,
      remainingByVersion: result.remainingByVersion,
    });
  }

  if (req.method === "POST" && path === "/admin/variables/purge-sealed") {
    const caller = requireAdminReady(state, req);
    await requireAdminReauth(state, req);
    const result = state.variables.purgeSealed({ actor: caller.principal });
    return jsonResponse({ count: result.count, deleted: result.count });
  }

  if (req.method === "GET" && path === "/admin/variables/status") {
    const caller = requireAdminReady(state, req);
    const status = state.variables.getVariableStatus();
    state.audit.record(caller.principal, "variable.admin.read", "status:", "scope=status");
    return jsonResponse(status);
  }

  if (req.method === "GET" && path === "/admin/variables") {
    const caller = requireAdminReady(state, req);
    const rawTenant = url.searchParams.get("tenant");
    const tenantFilter = rawTenant !== null && rawTenant.trim() !== "" ? rawTenant.trim() : null;
    let resolvedTenantId: string | null = null;
    if (tenantFilter) {
      const rec = state.registry.get(tenantFilter);
      if (!rec) throw new HttpError(404, `tenant ${tenantFilter} not found`);
      resolvedTenantId = rec.tenantId;
    }
    const rows = resolvedTenantId
      ? [...state.variables.listRows("platform", ""), ...state.variables.listRows("team", resolvedTenantId)]
      : state.variables.listAllRows();
    const metadata = metadataOnly(rows);
    state.audit.record(
      caller.principal,
      "variable.admin.read",
      resolvedTenantId ? `team:${resolvedTenantId}` : "all:",
      `tenant=${resolvedTenantId ?? "all"} count=${metadata.length} names=${namesOf(metadata)}`,
    );
    return jsonResponse({ variables: metadata });
  }

  if (platformItemAction) {
    const name = decodeVariablePathSegment(platformItemAction[1]!);
    const action = platformItemAction[2]!;

    if (action === "history" && req.method === "GET") {
      const caller = requireAdminReady(state, req);
      const listing = state.variables.listVariableHistory({ scope: "platform", scopeId: "", name });
      state.audit.record(
        caller.principal,
        "variable.admin.read",
        "platform:",
        `scope=platform name=${auditSafeEnvName(name)} history=1`,
      );
      return jsonResponse(buildVariableHistoryResponse(state, "platform:", listing));
    }

    if (action === "rollback" && req.method === "POST") {
      const caller = await requirePlatformWriter(state, req, ctx, name);
      const body = parseVariableRollbackBody(await readJsonBody(req));
      checkVariableRateLimit(state, "write", caller.principal);
      const result = state.variables.rollbackVariable({
        scope: "platform",
        scopeId: "",
        name,
        version: body.version,
        expectedVersion: body.expectedVersion,
        actor: caller.principal,
      });
      return jsonResponse(publicVariableRollbackResult(result));
    }

    return null;
  }

  if (platformItem) {
    const name = decodeVariablePathSegment(platformItem[1]!);

    if (req.method === "GET") {
      const caller = requireAdminReady(state, req);
      const row = state.variables.getRowByName("platform", "", name);
      if (!row) throw new HttpError(404, "variable not found", "not_found");
      const metadata = metadataOnly([row])[0]!;
      state.audit.record(
        caller.principal,
        "variable.admin.read",
        "platform:",
        `scope=platform name=${auditSafeEnvName(name)}`,
      );
      return jsonResponse({ variable: metadata });
    }

    if (req.method === "PUT") {
      const caller = await requirePlatformWriter(state, req, ctx, name);
      const body = parseVariableWriteBody(await readJsonBody(req));
      checkVariableRateLimit(state, "write", caller.principal);
      const result = state.variables.writeVariable({
        scope: "platform",
        scopeId: "",
        name,
        ...applyWriteBody(body),
        actor: caller.principal,
        isAttachTenant: false,
      });
      return jsonResponse(publicVariableWriteResult(result));
    }

    if (req.method === "DELETE") {
      const caller = await requirePlatformWriter(state, req, ctx, name);
      const version = parseRequiredVersion(url.searchParams.get("version"));
      checkVariableRateLimit(state, "write", caller.principal);
      const result = state.variables.deleteVariable({
        scope: "platform",
        scopeId: "",
        name,
        expectedVersion: version,
        actor: caller.principal,
      });
      return jsonResponse({ deleted: true, name: result.name, version: result.version });
    }
  }

  return null;
}
