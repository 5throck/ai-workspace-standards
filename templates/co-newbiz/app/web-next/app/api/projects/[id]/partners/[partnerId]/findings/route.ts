// 파트너 실사 지적사항 등록 (partner_dd_finding) — 검증 어휘는 테이블
// CHECK(마이그레이션 0031)가 SSOT다: severity-red|amber|green,
// workstream-financial_distress|ip_chain|general.
import { withRouteRefusalAudit } from "../../../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../../db/lib/access-control.ts";
import { ulid } from "../../../../../../../../../db/lib/ulid.ts";
import { authenticate } from "../../../../../../../lib/auth.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../../../lib/envelope.ts";
import { route } from "../../../../../../../lib/route.ts";
import { resolveRequestLocale } from "../../../../../../../lib/request-locale.ts";
import { overlayPartnerFindingRow } from "../../../../../../../lib/localization/s9-s12.ts";
import { visibleProject } from "../../../../../../../lib/project-visibility.ts";

const SEVERITIES = ["red", "amber", "green"] as const;
const WORKSTREAMS = ["financial_distress", "ip_chain", "general"] as const;

export const POST = route(
  async (request: Request, { params }: { params: Promise<{ id: string; partnerId: string }> }) => {
    const auth = authenticate(request);
    if (!auth.ok) return auth.response;
    const ctx = auth.auth;
    if (ctx.role === "viewer")
      return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
        forbidden("role_required", "Registering DD findings requires the analyst role or higher."),
      );
    const { id, partnerId } = await params;
    if (!visibleProject(ctx, id)) return notFound();
    const body = (await request.json().catch(() => null)) as {
      workstream?: string;
      severity?: string;
      description?: string;
      locale?: unknown;
    } | null;
    const workstream = body?.workstream?.trim();
    const severity = body?.severity?.trim();
    const description = body?.description?.trim();
    if (!workstream || !severity || !description) {
      return badRequest("invalid_request", "workstream, severity, and description are required.");
    }
    if (!(WORKSTREAMS as readonly string[]).includes(workstream)) {
      return badRequest("invalid_request", `workstream must be one of: ${WORKSTREAMS.join(" | ")}.`);
    }
    if (!(SEVERITIES as readonly string[]).includes(severity)) {
      return badRequest("invalid_request", `severity must be one of: ${SEVERITIES.join(" | ")}.`);
    }
    const db = getDb();
    if (!db.query("SELECT id FROM partner_candidate WHERE id = ? AND project_id = ?").get(partnerId, id))
      return notFound();
    const now = new Date().toISOString();
    const rowId = ulid();
    const contentLocale = await resolveRequestLocale(request, ctx, { db, explicit: body?.locale ?? null });
    db.run(
      `INSERT INTO partner_dd_finding (id, project_id, partner_id, workstream, severity, description, created_at, content_locale)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [rowId, id, partnerId, workstream, severity, description, now, contentLocale],
    );
    appendAudit(db, { actor: ctx.userId, action: "partner_dd_finding.create", target: `${id}:${rowId}`, now });
    const created = db.query("SELECT * FROM partner_dd_finding WHERE id = ?").get(rowId) as Record<string, unknown>;
    return ok(overlayPartnerFindingRow(db, created, contentLocale), 201);
  },
);
