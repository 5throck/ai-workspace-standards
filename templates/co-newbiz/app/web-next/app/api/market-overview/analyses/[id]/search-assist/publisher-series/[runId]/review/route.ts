import { z } from "zod";

import { getDb } from "../../../../../../../../../../../db/client.ts";
import { authenticate, humanOnlyDenied, requireBusinessActor } from "../../../../../../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../../../../../../lib/envelope.ts";
import {
  buildSourcedRegionalMatrix,
  sourcedRegionalModelSchema,
} from "../../../../../../../../../lib/market-sourced-regional-model.ts";
import {
  checkMatrixConsistencyDetailed,
  checkSectionScope,
  checkSegmentAxis,
  isCompleteSizingMatrix,
} from "../../../../../../../../../lib/market-sizing.ts";
import {
  decidePublisherEvidenceDraft,
  getPublisherEvidenceRun,
  latestPublisherBaseVersion,
  recordPublisherEvidenceDraft,
} from "../../../../../../../../../lib/s1-publisher-evidence-store.ts";
import {
  attachReviewDraft,
  getEvidenceReviewBaseMatrix,
  getEvidenceReviewRecord,
} from "../../../../../../../../../lib/s1-evidence-review-store.ts";
import { canonicalUrlKey } from "../../../../../../../../../lib/s1-query-expansion.ts";

type Context = { params: Promise<{ id: string; runId: string }> };
const draftSchema = z.strictObject({ sourced_regional_model: sourcedRegionalModelSchema });
const decisionSchema = z.strictObject({
  draft_id: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/),
  model_digest: z.string().regex(/^[0-9a-f]{64}$/),
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().min(1).max(4000),
  acknowledge_evidence_limits: z.boolean().optional(),
});

export async function POST(request: Request, { params }: Context) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write");
  if (denied) return denied;
  const parsed = draftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest("invalid_sourced_model", "Provide a validated sourced regional model.");
  const { id, runId } = await params;
  const db = getDb();
  const run = getPublisherEvidenceRun(db, id, runId);
  if (!run) return notFound("Publisher evidence run not found.");
  const model = parsed.data.sourced_regional_model;
  if (model.publisher_evidence_run_id && model.publisher_evidence_run_id !== runId) {
    return badRequest("publisher_run_mismatch", "The model refers to another evidence run.");
  }
  model.publisher_evidence_run_id = runId;
  if (model.base_version_no !== run.base_version_no || run.base_version_no !== latestPublisherBaseVersion(db, id)) {
    return fail(409, "stale_base_version", "Use publisher evidence gathered for the current analysis version.");
  }
  const anchor = model.sources.find((source) => source.key === model.anchor_source_key);
  if (
    !anchor ||
    !run.evidence.pages.some(
      (page) => page.status === "evidence_found" && canonicalUrlKey(page.url) === canonicalUrlKey(anchor.url),
    )
  )
    return badRequest(
      "publisher_anchor_unavailable",
      "The anchor must have public evidence in the linked publisher run.",
    );

  let base: unknown = null;
  if (run.base_version_no === 0) {
    base = getEvidenceReviewBaseMatrix(db, id) ?? null;
    if (!base) {
      return badRequest(
        "base_matrix_unavailable",
        "The pending first-version review does not carry a base matrix to build the sourced model from.",
      );
    }
  } else {
    const row = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? AND version_no = ?")
      .get(id, run.base_version_no) as { payload: string } | null;
    if (!row) return notFound("Source analysis version not found.");
    try {
      base = (JSON.parse(row.payload) as { matrix?: unknown }).matrix;
    } catch {
      return badRequest("invalid_base_version", "The existing analysis version could not be read.");
    }
  }
  if (!isCompleteSizingMatrix(base) || base.marketGeography !== "global") {
    return badRequest(
      "invalid_base_version",
      "Only a complete global S1 version can serve as the publisher model base.",
    );
  }
  const built = buildSourcedRegionalMatrix(model, base);
  if ("error" in built) return badRequest("invalid_sourced_model", built.error);
  const { matrix } = built;
  const violations = [
    ...checkMatrixConsistencyDetailed(matrix).violations,
    ...checkSectionScope(matrix).violations,
    ...checkSegmentAxis(matrix),
  ];
  if (violations.length)
    return fail(422, "matrix_inconsistent", "The model preview did not pass validation.", { violations });

  const projectionYear = model.normalization_year ?? 2030;
  const regions = matrix.regions.map((region) => {
    const cells = Object.entries(matrix.baseline2026[region.code]);
    return {
      code: region.code,
      label: region.label,
      baseline_usd_b: cells.reduce((sum, [, size]) => sum + size, 0),
      projected_usd_b: cells.reduce(
        (sum, [segment, size]) => sum + size * (1 + matrix.cagrBase[region.code][segment]) ** (projectionYear - 2026),
        0,
      ),
    };
  });
  const reviewRecord = getEvidenceReviewRecord(db, id);
  const matchingReview = reviewRecord && reviewRecord.run_id === runId ? reviewRecord : null;
  const preview = {
    industry: matrix.industryLabel,
    baseline_usd_b: matrix.anchor.total,
    projection_year: projectionYear,
    projected_usd_b: regions.reduce((sum, region) => sum + region.projected_usd_b, 0),
    regions,
    reconciliation: matrix.sourcedRegionalReconciliation ?? null,
    limitations: matrix.limitations,
    ...(matchingReview
      ? {
          coverage_summary: matchingReview.payload.coverage_summary,
          comparability: matchingReview.payload.comparability,
          supporting_candidates: matchingReview.payload.supporting_candidates,
          missing_actions: matchingReview.payload.missing_actions,
          reasons: matchingReview.payload.reasons,
        }
      : {}),
  };
  const draft = recordPublisherEvidenceDraft(db, runId, model, preview, auth.auth.userId);
  attachReviewDraft(db, { analysisId: id, runId, draftId: draft.id, modelDigest: draft.model_digest });
  return ok({ draft });
}

export async function PATCH(request: Request, { params }: Context) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied =
    requireBusinessActor(auth.auth, "write") ??
    humanOnlyDenied(auth.auth, "A person must record the publisher evidence decision.");
  if (denied) return denied;
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return badRequest("invalid_request", "Provide the decision, reviewed draft digest and rationale.");
  const value = parsed.data;
  if (value.decision === "approved" && !value.acknowledge_evidence_limits) {
    return badRequest(
      "evidence_limits_acknowledgement_required",
      "Review missing evidence, conflicts and model assumptions before approval.",
    );
  }

  const { id, runId } = await params;
  const result = decidePublisherEvidenceDraft(getDb(), {
    analysisId: id,
    runId,
    draftId: value.draft_id,
    digest: value.model_digest,
    decision: value.decision,
    reason: value.reason,
    actor: auth.auth.userId,
  });
  if ("error" in result && result.error)
    return result.error === "not_found"
      ? notFound("Publisher evidence draft not found.")
      : fail(409, result.error, "The reviewed draft changed, was already decided, or uses an older base version.");
  return ok(result);
}
