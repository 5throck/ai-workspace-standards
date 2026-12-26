// S10 투자구조 설계 (flow.spec v2.2.0) — GET: the deal-structure hypotheses
// (ADR-0045 four-axis vehicle review) plus the financing plan (sources &
// uses, migration 0075); POST: one action endpoint for the two deliberate
// writes — hypothesize/complete-four-axis via the governance repository,
// add/remove financing lines via the financing-plan repository. Member-
// visible only (FR-SEC-01); the four-axis completion flag has exactly one
// setter and demands an artifact reference — the route just forwards to it.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, humanOnlyDenied } from "../../../../../lib/auth.ts";
import {
  completeFourAxisReview,
  getHypotheses,
  hypothesize,
  type HypothesisRow,
} from "../../../../../../../db/repositories/deal-structure-hypothesis.repository.ts";
import {
  addFinancingEntry,
  financingCertainty,
  financingTotals,
  listFinancingEntries,
  removeFinancingEntry,
} from "../../../../../../../db/repositories/financing-plan.repository.ts";
import { badRequest, notFound, ok, forbidden } from "../../../../../lib/envelope.ts";
import { route } from "../../../../../lib/route.ts";
import { recordHumanFinalForStageArtifacts } from "../../../../../lib/review/human-final.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { greenfieldHypothesisIssue } from "../../../../../lib/greenfield-structure.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { overlayDealStructureHypothesis, overlayFinancingEntry } from "../../../../../lib/localization/s9-s12.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";

interface DealStructureView {
  hypotheses: HypothesisRow[];
  financing: {
    entries: ReturnType<typeof listFinancingEntries>;
    totals: ReturnType<typeof financingTotals>;
    /** 2026-10-21 — certainty-of-funds fact over the source lines (S11 step 4 reads this). */
    certainty: ReturnType<typeof financingCertainty>;
  };
}

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const entries = listFinancingEntries(id, db).map((entry) => overlayFinancingEntry(db, entry, locale));
  const view: DealStructureView = {
    hypotheses: getHypotheses(id, db).map((hyp) => overlayDealStructureHypothesis(db, hyp, locale)),
    financing: {
      entries,
      totals: financingTotals(id, db),
      certainty: financingCertainty(id, db),
    },
  };
  return ok(view, 200);
});

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Recording deal-structure design requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id)) return notFound();
  const db = getDb();
  const ip = resolveClientIdentity(request).ip;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.action === "complete_four_axis") {
    const denied = humanOnlyDenied(ctx, "Four-axis completion is a human act in a web session.");
    if (denied) return denied;
  }
  const action = body?.action;
  const contentLocale = await resolveRequestLocale(request, ctx, {
    db,
    explicit: (body as { locale?: unknown } | null)?.locale ?? null,
  });

  try {
    if (action === "hypothesize") {
      // ADR-0160: greenfield establishment structure — M&A-only inputs rejected.
      // Returns null for brownfield/unrouted projects (their path is unchanged).
      const gfIssue = greenfieldHypothesisIssue(id, body ?? {}, db);
      if (gfIssue) return badRequest("greenfield_field_not_applicable", gfIssue);
      const row = hypothesize(
        {
          project_id: id,
          run_id: (body?.run_id as string | undefined) ?? null,
          asset_or_stock: body?.asset_or_stock as HypothesisRow["asset_or_stock"],
          stake_type: body?.stake_type as HypothesisRow["stake_type"],
          instrument_mix: body?.instrument_mix as HypothesisRow["instrument_mix"],
          vehicle: body?.vehicle as HypothesisRow["vehicle"],
          commercialization_path: body?.commercialization_path as HypothesisRow["commercialization_path"],
          tax_structure_note: (body?.tax_structure_note as string | undefined) ?? null,
          liability_isolation_note: (body?.liability_isolation_note as string | undefined) ?? null,
          financing_leverage_note: (body?.financing_leverage_note as string | undefined) ?? null,
          exit_structure_note: (body?.exit_structure_note as string | undefined) ?? null,
          hypothesized_by: ctx.userId,
          rationale: (body?.rationale as string | undefined) ?? "",
          contentLocale,
          ip,
        },
        db,
      );
      return ok(overlayDealStructureHypothesis(db, row, contentLocale), 201);
    }
    if (action === "complete_four_axis") {
      const hypothesisId = body?.hypothesis_id as string | undefined;
      const artifactRef = body?.artifact_ref as string | undefined;
      if (!hypothesisId || !artifactRef?.trim()) {
        return badRequest(
          "invalid_request",
          "hypothesis_id and artifact_ref (a deal_structure_review artifact reference) are required.",
        );
      }
      const row = completeFourAxisReview(
        { hypothesis_id: hypothesisId, reviewed_by: ctx.userId, artifact_ref: artifactRef.trim(), ip },
        db,
      );
      // ADR-0153: the human's four-axis completion (reviewed_by recorded) is the
      // human_final review of the S10 artifacts.
      recordHumanFinalForStageArtifacts("S10", id, ctx.userId, "deal_structure_four_axis");
      return ok(overlayDealStructureHypothesis(db, row, contentLocale), 200);
    }
    if (action === "add_financing_entry") {
      const kind = body?.kind as string | undefined;
      if (kind !== "source" && kind !== "use") return badRequest("invalid_request", "kind must be source or use.");
      const row = addFinancingEntry(
        {
          project_id: id,
          kind,
          name: (body?.name as string | undefined) ?? "",
          amount_krw_m: Number(body?.amount_krw_m),
          note: (body?.note as string | undefined) ?? null,
          evidence_kind: (body?.evidence_kind as string | undefined) ?? null,
          evidence_ref: (body?.evidence_ref as string | undefined) ?? null,
          created_by: ctx.userId,
          ip,
        },
        db,
      );
      return ok(overlayFinancingEntry(db, row, contentLocale), 201);
    }
    if (action === "remove_financing_entry") {
      const entryId = body?.entry_id as string | undefined;
      if (!entryId) return badRequest("invalid_request", "entry_id is required.");
      const removed = removeFinancingEntry(id, entryId, ctx.userId, db, ip);
      if (!removed) return notFound();
      return ok({ ok: true }, 200);
    }
    return badRequest(
      "invalid_action",
      "action must be one of: hypothesize | complete_four_axis | add_financing_entry | remove_financing_entry.",
    );
  } catch (err) {
    return badRequest(
      "deal_structure_write_failed",
      err instanceof Error ? err.message : "Deal-structure write failed.",
    );
  }
});
