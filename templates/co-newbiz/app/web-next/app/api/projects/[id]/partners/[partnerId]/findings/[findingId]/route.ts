// 파트너 실사 지적사항 수정/삭제 — project+partner 스코프 검증 후 갱신.
import { withRouteRefusalAudit } from "../../../../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../../../db/lib/access-control.ts";
import { authenticate } from "../../../../../../../../lib/auth.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../../../../lib/envelope.ts";
import { route } from "../../../../../../../../lib/route.ts";
import { resolveRequestLocale } from "../../../../../../../../lib/request-locale.ts";
import { overlayPartnerFindingRow } from "../../../../../../../../lib/localization/s9-s12.ts";
import { visibleProject } from "../../../../../../../../lib/project-visibility.ts";

// 테이블 CHECK(마이그레이션 0031)와 같은 어휘 — severity red|amber|green,
// workstream financial_distress|ip_chain|general.
const SEVERITIES = ["red", "amber", "green"];
const WORKSTREAMS = ["financial_distress", "ip_chain", "general"];

export const PUT = route(
  async (request: Request, { params }: { params: Promise<{ id: string; partnerId: string; findingId: string }> }) => {
    const auth = authenticate(request);
    if (!auth.ok) return auth.response;
    const ctx = auth.auth;
    if (ctx.role === "viewer")
      return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
        forbidden("role_required", "Updating DD findings requires the analyst role or higher."),
      );
    const { id, partnerId, findingId } = await params;
    if (!visibleProject(ctx, id)) return notFound();
    const db = getDb();
    const existing = db
      .query("SELECT id FROM partner_dd_finding WHERE id = ? AND partner_id = ? AND project_id = ?")
      .get(findingId, partnerId, id) as { id: string } | undefined;
    if (!existing) return notFound();
    const body = (await request.json().catch(() => null)) as {
      workstream?: string;
      severity?: string;
      description?: string;
      locale?: unknown;
    } | null;
    if (body?.workstream && !WORKSTREAMS.includes(body.workstream.trim())) {
      return badRequest("invalid_request", `workstream must be one of: ${WORKSTREAMS.join(" | ")}.`);
    }
    if (body?.severity && !SEVERITIES.includes(body.severity.trim())) {
      return badRequest("invalid_request", `severity must be one of: ${SEVERITIES.join(" | ")}.`);
    }
    const now = new Date().toISOString();
    const contentLocale = await resolveRequestLocale(request, ctx, { db, explicit: body?.locale ?? null });
    db.run(
      `UPDATE partner_dd_finding SET
       workstream = COALESCE(?, workstream),
       severity = COALESCE(?, severity),
       description = COALESCE(?, description),
       content_locale = ?
     WHERE id = ?`,
      [
        body?.workstream?.trim() || null,
        body?.severity?.trim() || null,
        body?.description?.trim() || null,
        contentLocale,
        findingId,
      ],
    );
    appendAudit(db, { actor: ctx.userId, action: "partner_dd_finding.update", target: `${id}:${findingId}`, now });
    const updated = db.query("SELECT * FROM partner_dd_finding WHERE id = ?").get(findingId) as Record<string, unknown>;
    return ok(overlayPartnerFindingRow(db, updated, contentLocale), 200);
  },
);

export const DELETE = route(
  async (request: Request, { params }: { params: Promise<{ id: string; partnerId: string; findingId: string }> }) => {
    const auth = authenticate(request);
    if (!auth.ok) return auth.response;
    const ctx = auth.auth;
    if (ctx.role === "viewer")
      return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
        forbidden("role_required", "Deleting DD findings requires the analyst role or higher."),
      );
    const { id, partnerId, findingId } = await params;
    if (!visibleProject(ctx, id)) return notFound();
    const db = getDb();
    const existing = db
      .query("SELECT id FROM partner_dd_finding WHERE id = ? AND partner_id = ? AND project_id = ?")
      .get(findingId, partnerId, id) as { id: string } | undefined;
    if (!existing) return notFound();
    const now = new Date().toISOString();
    db.run("DELETE FROM partner_dd_finding WHERE id = ?", [findingId]);
    appendAudit(db, { actor: ctx.userId, action: "partner_dd_finding.delete", target: `${id}:${findingId}`, now });
    return ok({ deleted: findingId }, 200);
  },
);
