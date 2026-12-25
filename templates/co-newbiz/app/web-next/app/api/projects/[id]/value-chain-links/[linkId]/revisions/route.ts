// POST /api/projects/[id]/value-chain-links/[linkId]/revisions — revise a live
// judged link (ADR-0210, design 2026-12-09-value-chain-link-supersede-design 4).
// Full replacement of the value fields plus a required reason; the successor is
// created and the target superseded in one repository transaction. Optional
// Idempotency-Key (ADR-0209). Never edits a row in place.
import { withRouteRefusalAudit } from "../../../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../../../db/client.ts";
import { authenticate } from "../../../../../../../lib/auth.ts";
import { badRequest, fail, forbidden, notFound, ok } from "../../../../../../../lib/envelope.ts";
import { visibleProject } from "../../../../../../../lib/project-visibility.ts";
import {
  EdgeImmutableError,
  LinkCycleError,
  LinkNotFoundError,
  LinkSupersededError,
  RevisionUnchangedError,
  SupersedeReasonRequiredError,
  reviseValueChainLink,
} from "../../../../../../../../../db/repositories/value-chain-link.repository.ts";
import { idempotencyErrorResponse, readIdempotencyKey } from "../../../../../../../lib/idempotency-http.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; linkId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Revising value-chain links requires the analyst role or higher."),
    );
  const { id, linkId } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();

  const idem = readIdempotencyKey(request);
  if ("response" in idem) return idem.response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return badRequest("link_rejected", "A JSON body is required.");
  if (body.direction !== "upstream" && body.direction !== "downstream") {
    return badRequest("invalid_direction", "direction must be upstream or downstream.");
  }
  const num = (k: string) => (body[k] as number | null | undefined) ?? null;
  const str = (k: string) => (body[k] as string | null | undefined) ?? null;

  try {
    const { link, superseded_link_id, replayed } = reviseValueChainLink(
      getDb(),
      {
        project_id: id,
        link_id: linkId,
        from_industry_id: typeof body.from_industry_id === "string" ? body.from_industry_id.trim() : undefined,
        to_industry_id: typeof body.to_industry_id === "string" ? body.to_industry_id.trim() : undefined,
        direction: body.direction,
        elasticity: num("elasticity"),
        lag_months: num("lag_months"),
        correlation: num("correlation"),
        r2: num("r2"),
        pass_through_rate: num("pass_through_rate"),
        pass_through_lag_months: num("pass_through_lag_months"),
        concentration_hhi: num("concentration_hhi"),
        switching_cost_grade: str("switching_cost_grade"),
        substitution_threat: str("substitution_threat"),
        evidence_ref: str("evidence_ref"),
        reason: typeof body.reason === "string" ? body.reason : "",
        actor: auth.auth.userId,
      },
      idem.key,
    );
    if (replayed) return ok({ link }, 200, { link_id: link.id, superseded_link_id, idempotent_replay: true });
    return ok({ link }, 201, { link_id: link.id, superseded_link_id });
  } catch (err) {
    if (err instanceof LinkNotFoundError)
      return fail(404, "link_not_found", "No such value-chain link in this project.");
    if (err instanceof LinkSupersededError) {
      return fail(
        409,
        "link_superseded",
        "This link was already revised or retired; reload and revise the current one.",
        {
          current_link_id: err.currentLinkId,
        },
      );
    }
    if (err instanceof EdgeImmutableError)
      return badRequest("edge_immutable", "The industries of a link cannot change; retire it and register a new one.");
    if (err instanceof SupersedeReasonRequiredError)
      return badRequest("supersede_reason_required", "A reason for the revision is required.");
    if (err instanceof RevisionUnchangedError)
      return fail(422, "revision_unchanged", "No value differs from the current link; nothing was stored.");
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
    return badRequest("link_rejected", err instanceof Error ? err.message : "Link revision failed.");
  }
}
