// Portfolio paused-pipeline read — ONE request for the whole /deals board
// (design 2026-12-13-deals-period-grouping §10 R1). Replaces the board's
// per-opportunity loop over /api/opportunities/{id}/pipeline/status, which cost
// one request per card (21 today, ~210 at 10×).
//
// Behaviour parity with the per-opportunity route: it returns the opportunity's
// newest ACTIVE run across both segments, and only when that run is paused —
// see lib/pipeline-paused.ts. maybeReopenStaleS12 is deliberately NOT called
// here: it only reopens a COMPLETED project run whose S12 went stale, and a
// completed run never renders a paused banner. Keeping the read side-effect
// free matters because this endpoint answers a board render.
import { getDb } from "../../../../../../db/client.ts";
import { pauseLinkFor, type PipelineRunRow } from "../../../../lib/pipeline.ts";
import { listPausedPipelineRuns } from "../../../../lib/pipeline-paused.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { visibleProject } from "../../../../lib/project-visibility.ts";
import { ok } from "../../../../lib/envelope.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "read");
    if (denied) return denied;
  }
  const paused = [];
  for (const run of listPausedPipelineRuns(getDb())) {
    // Deny-by-default: a project-segment run is only reported when the caller
    // can see that project (the same gate /api/portfolio/pipeline applies).
    if (run.entity_type === "project" && visibleProject(auth.auth, run.entity_id) === null) continue;
    const carrier = { entity_type: run.entity_type, entity_id: run.entity_id } as Pick<
      PipelineRunRow,
      "entity_type" | "entity_id"
    >;
    paused.push({
      entity_id: run.entity_id,
      opportunity_id: run.opportunity_id,
      pipeline_run_id: run.pipeline_run_id,
      paused_reason: run.paused_reason,
      deep_link: pauseLinkFor(run.paused_reason, carrier),
    });
  }
  return ok(paused, 200, { count: paused.length });
}
