// GET/POST /api/projects/[id]/value-chain-links — the judged-link surface
// (ADR-0116 Phase 5). GET lists the project's value_chain_link rows; POST
// creates one (analyst+, validated payload, audit-logged). Statistical
// numbers (β/R² from regressions) belong to proxy_link via calibrate — this
// endpoint never writes them as input.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { badRequest, fail, forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import {
  DuplicateLinkError,
  LinkCycleError,
  listLinks,
  registerValueChainLink,
} from "../../../../../../../db/repositories/value-chain-link.repository.ts";
import { idempotencyErrorResponse, readIdempotencyKey } from "../../../../../lib/idempotency-http.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const history = new URL(request.url).searchParams.get("history") === "1";
  const links = listLinks(getDb(), id, { history });
  return ok({ links }, 200, { count: links.length });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Registering value-chain links requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();

  // Idempotency-Key (optional, ADR-0209): read only after auth/CSRF/role/membership above.
  const idem = readIdempotencyKey(request);
  if ("response" in idem) return idem.response;

  const body = (await request.json().catch(() => null)) as {
    from_industry_id?: string;
    to_industry_id?: string;
    direction?: string;
    elasticity?: number | null;
    lag_months?: number | null;
    correlation?: number | null;
    r2?: number | null;
    pass_through_rate?: number | null;
    pass_through_lag_months?: number | null;
    concentration_hhi?: number | null;
    switching_cost_grade?: string | null;
    substitution_threat?: string | null;
    evidence_ref?: string | null;
  } | null;

  if (!body?.from_industry_id?.trim() || !body?.to_industry_id?.trim()) {
    return badRequest("industries_required", "Both from_industry_id and to_industry_id are required.");
  }
  if (body.direction !== "upstream" && body.direction !== "downstream") {
    return badRequest("invalid_direction", "direction must be upstream or downstream.");
  }

  try {
    const { link, replayed } = registerValueChainLink(
      getDb(),
      {
        project_id: id,
        from_industry_id: body.from_industry_id.trim(),
        to_industry_id: body.to_industry_id.trim(),
        direction: body.direction,
        elasticity: body.elasticity ?? null,
        lag_months: body.lag_months ?? null,
        correlation: body.correlation ?? null,
        r2: body.r2 ?? null,
        pass_through_rate: body.pass_through_rate ?? null,
        pass_through_lag_months: body.pass_through_lag_months ?? null,
        concentration_hhi: body.concentration_hhi ?? null,
        switching_cost_grade: body.switching_cost_grade ?? null,
        substitution_threat: body.substitution_threat ?? null,
        evidence_ref: body.evidence_ref ?? null,
        assessed_by: auth.auth.userId,
      },
      idem.key,
    );
    if (replayed) return ok({ link }, 200, { link_id: link.id, idempotent_replay: true });
    return ok({ link }, 201, { link_id: link.id });
  } catch (err) {
    if (err instanceof DuplicateLinkError) {
      return fail(409, "duplicate_link", "A link for this edge already exists; revise the existing link instead.", {
        existing_link_id: err.existingLinkId,
        existing_direction: err.existingDirection,
        existing_assessed_at: err.existingAssessedAt,
      });
    }
    if (err instanceof LinkCycleError) {
      return fail(
        409,
        "link_cycle",
        "This link would close a cycle in the project's value chain; nothing was stored.",
        {
          cycle_industry_ids: err.cycleIndustryIds,
          cycle_link_ids: err.cycleLinkIds,
        },
      );
    }
    const keyed = idempotencyErrorResponse(err);
    if (keyed) return keyed;
    return badRequest("link_rejected", err instanceof Error ? err.message : "Link registration failed.");
  }
}
