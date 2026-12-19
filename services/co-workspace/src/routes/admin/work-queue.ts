/**
 * Operator work queue (2026-12-19 UI design §"Operator console" + §"Stages" stage 3):
 * a navigation read model built from ALREADY-AUTHORIZED status and audit sources, with
 * filters for provisioning failures, tenant-loop eligibility/failures and other
 * actionable items. It is a navigation view (each item names the existing owner view);
 * nothing here mutates state.
 *
 * Sources (all owned elsewhere — this route only reads them):
 *   - tenant registry      → tenants whose provisioning FAILED (the actionable set);
 *   - tenant-loop export   → freshness/eligibility of the registry export written to
 *                            `<workspaceDir>/.pipeline-state/tenant-loop-registry.json`;
 *   - audit log            → recent actionable signals (login failures, access denials)
 *                            within a bounded window.
 * Every response rides the admin dispatcher's `no-store` + `Vary: Cookie` headers; the
 * endpoint is admin-only via the central admin gate (requireAdminReady re-checked here).
 */

import { jsonResponse } from "../../http";
import { requireAdminReady } from "../../access";
import { tenantLoopRegistryPath, readTenantLoopExport } from "../../tenant-loop";
import type { GatewayState } from "../../state";
import type { Ctx } from "../ctx";

const AUDIT_WINDOW_MIN = 60;
const AUDIT_SAMPLE = 2000;

export async function handleWorkQueue(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  if (req.method === "GET" && path === "/admin/work-queue") {
    requireAdminReady(state, req);
    const now = Date.now();
    const tenants = state.registry.list();

    // 1. Provisioning failures — the actionable tenant set (name/error already exposed on
    //    the existing admin tenants API; the queue only points at them).
    const provisioningFailures = tenants
      .filter((t) => t.status === "failed")
      .map((t) => ({
        tenantId: t.tenantId,
        variant: t.variant,
        name: t.name ?? null,
        teamKind: t.teamKind ?? "personal",
        error: t.error ?? null,
        createdAt: t.createdAt,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // 2. Tenant-loop export freshness — the workspace reader fails closed on a stale
    //    (>24h) export; a missing/unreadable/stale export is the loop actionable signal.
    const loopPath = tenantLoopRegistryPath(state.cfg.workspaceDir);
    let tenantLoop: {
      status: "ok" | "stale" | "missing" | "unreadable";
      writtenAt: string | null;
      tenants: number;
      enrolled: number;
    };
    try {
      const exported = readTenantLoopExport(state.cfg.workspaceDir);
      if (!exported) {
        tenantLoop = { status: "missing", writtenAt: null, tenants: 0, enrolled: 0 };
      } else {
        const writtenMs = Date.parse(exported.writtenAt ?? "");
        const stale = !Number.isFinite(writtenMs) || now - writtenMs > 24 * 3600 * 1000;
        tenantLoop = {
          status: stale ? "stale" : "ok",
          writtenAt: exported.writtenAt ?? null,
          tenants: tenants.length,
          enrolled: Array.isArray(exported.tenants) ? exported.tenants.length : 0,
        };
      }
    } catch {
      tenantLoop = { status: "unreadable", writtenAt: null, tenants: 0, enrolled: 0 };
    }
    void loopPath;

    // 3. Recent audit signals (bounded window + sample) — counts only, no free-text.
    const since = new Date(now - AUDIT_WINDOW_MIN * 60 * 1000).toISOString();
    const entries = state.audit.list(AUDIT_SAMPLE);
    let loginFailed = 0;
    let accessDenied = 0;
    for (const e of entries) {
      if (e.at < since) continue;
      if (e.action === "login.failed") loginFailed += 1;
      if (e.action === "tenant.access.denied" || e.action === "admin.access.denied") accessDenied += 1;
    }

    return jsonResponse({
      asOf: new Date(now).toISOString(),
      provisioningFailures,
      tenantLoop,
      auditSignals: {
        windowMinutes: AUDIT_WINDOW_MIN,
        loginFailed,
        accessDenied,
      },
    });
  }
  return null;
}
