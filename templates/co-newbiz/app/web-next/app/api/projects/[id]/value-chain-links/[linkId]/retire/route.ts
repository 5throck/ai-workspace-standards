// POST /api/projects/[id]/value-chain-links/[linkId]/retire — retire a live
// judged link without a successor (ADR-0210, design 4). Required reason;
// optional Idempotency-Key (ADR-0209). The row is frozen, never deleted.
import { withRouteRefusalAudit } from "../../../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../../../db/client.ts";
import { authenticate } from "../../../../../../../lib/auth.ts";
import { badRequest, fail, forbidden, notFound, ok } from "../../../../../../../lib/envelope.ts";
import { visibleProject } from "../../../../../../../lib/project-visibility.ts";
import {
  LinkNotFoundError,
  LinkSupersededError,
  SupersedeReasonRequiredError,
  retireValueChainLink,
} from "../../../../../../../../../db/repositories/value-chain-link.repository.ts";
import { idempotencyErrorResponse, readIdempotencyKey } from "../../../../../../../lib/idempotency-http.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; linkId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Retiring value-chain links requires the analyst role or higher."),
    );
  const { id, linkId } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();

  const idem = readIdempotencyKey(request);
  if ("response" in idem) return idem.response;

  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  try {
    const { link, replayed } = retireValueChainLink(
      getDb(),
      {
        project_id: id,
        link_id: linkId,
        reason: typeof body?.reason === "string" ? body.reason : "",
        actor: auth.auth.userId,
      },
      idem.key,
    );
    return ok({ link }, 200, replayed ? { link_id: link.id, idempotent_replay: true } : { link_id: link.id });
  } catch (err) {
    if (err instanceof LinkNotFoundError)
      return fail(404, "link_not_found", "No such value-chain link in this project.");
    if (err instanceof LinkSupersededError) {
      return fail(
        409,
        "link_superseded",
        "This link was already revised or retired; reload to see the current state.",
        {
          current_link_id: err.currentLinkId,
        },
      );
    }
    if (err instanceof SupersedeReasonRequiredError)
      return badRequest("supersede_reason_required", "A reason for retiring the link is required.");
    const keyed = idempotencyErrorResponse(err);
    if (keyed) return keyed;
    return badRequest("link_rejected", err instanceof Error ? err.message : "Link retirement failed.");
  }
}
