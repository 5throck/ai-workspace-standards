/** Admin route dispatcher. Each module answers the paths it owns and returns null otherwise.
 * 2026-12-19 UI design (§Admin-only access): EVERY admin response — API, error, and redirect —
 * carries `Cache-Control: no-store` + `Vary: Cookie` (withAdminHeaders), so no shared cache
 * can replay admin data to another or revoked principal. */

import { HttpError, withAdminHeaders } from "../../http";
import type { GatewayState } from "../../state";
import type { Ctx } from "../ctx";
import { handleLegacy } from "./legacy";
import { handleUsers } from "./users";
import { handleGroups } from "./groups";
import { handlePolicies } from "./policies";
import { handleAdminTenants } from "./tenants";
import { handleTenantLoop } from "./tenant-loop";
import { handleAdminVariables } from "./variables";
import { handleWorkQueue } from "./work-queue";

export async function handleAdmin(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  // Design §10: console mutations always carry the SEC-09 header. Unlike the global guard, this
  // applies even when an API key is presented, because the console's credential is a cookie.
  const adminPath = path === "/admin" || path.startsWith("/admin/");
  if (adminPath && req.method !== "GET" && req.method !== "HEAD" && req.headers.get("x-requested-with") !== "co-workspace") {
    throw new HttpError(403, "missing x-requested-with header (CSRF guard)");
  }
  if (path === "/admin" || path === "/admin.js") return null; // page + script asset: served by routes/public.ts
  const routed =
    (await handleUsers(state, req, ctx)) ??
    (await handleGroups(state, req, ctx)) ??
    (await handlePolicies(state, req, ctx)) ??
    (await handleAdminTenants(state, req, ctx)) ??
    (await handleAdminVariables(state, req, ctx)) ??
    (await handleLegacy(state, req, ctx)) ??
    (await handleTenantLoop(state, req, ctx)) ??
    (await handleWorkQueue(state, req, ctx));
  return routed ? withAdminHeaders(routed) : null;
}
