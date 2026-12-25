// GET/PUT /api/projects/[id]/risk-assessment — the person's likelihood/impact
// assessment for the S9 risk heatmap (2026-10-19 decider question: the
// auto-derived heatmap had hardcoded likelihood). GET returns the latest
// assessment per item (with mitigation) plus the append-only history; PUT
// records one assessment (analyst+ person-only, audited — boundary #2) as a
// new ledger row (migration 0160, ADR-0122 #2 "risk ledger"; the 0156 sidecar
// was folded into the ledger by 0164). The auto-derived values remain the
// default display when no assessment exists.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { badRequest, fail, notFound, ok } from "../../../../../lib/envelope.ts";
import { route } from "../../../../../lib/route.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { overlayRiskAssessmentRow } from "../../../../../lib/localization/s9-s12.ts";
import {
  latestRiskAssessments,
  recordRiskAssessment,
  riskAssessmentHistory,
  validateRiskAssessmentInput,
  RiskAssessmentValidationError,
} from "../../../../../lib/risk-assessment.ts";

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const db = getDb();
  const url = new URL(request.url);
  const key = url.searchParams.get("key") ?? undefined;
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const history = riskAssessmentHistory(db, id, key).map((row) => overlayRiskAssessmentRow(db, row, locale));
  const latestIdByKey = new Map<string, string>();
  for (const row of history) {
    if (!latestIdByKey.has(row.item_key)) latestIdByKey.set(row.item_key, row.id);
  }
  const rawOverrides = latestRiskAssessments(db, id);
  const overrides = Object.fromEntries(
    Object.entries(rawOverrides).map(([itemKey, rec]) => {
      const rowId = latestIdByKey.get(itemKey);
      if (!rowId) return [itemKey, rec];
      const overlaid = overlayRiskAssessmentRow(db, { id: rowId, item_key: itemKey, ...rec }, locale);
      return [itemKey, overlaid];
    }),
  );
  return ok({ overrides, history }, 200);
});

export const PUT = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Recording risk judgements requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const body = (await request.json().catch(() => null)) as {
    key?: unknown;
    likelihood?: unknown;
    impact?: unknown;
    mitigation?: unknown;
    locale?: unknown;
  } | null;
  try {
    const v = validateRiskAssessmentInput({
      key: body?.key,
      likelihood: body?.likelihood,
      impact: body?.impact,
      mitigation: body?.mitigation,
    });
    const rec = recordRiskAssessment(getDb(), {
      projectId: id,
      key: v.key,
      likelihood: v.likelihood,
      impact: v.impact,
      mitigation: v.mitigation,
      by: auth.auth.userId,
    });
    const locale = await resolveRequestLocale(request, auth.auth, {
      db: getDb(),
      explicit: body?.locale ?? null,
    });
    return ok(
      {
        id: rec.id,
        key: v.key,
        likelihood: v.likelihood,
        impact: v.impact,
        mitigation: v.mitigation,
        recorded_at: rec.at,
        _localization: overlayRiskAssessmentRow(
          getDb(),
          {
            id: rec.id,
            item_key: v.key,
            mitigation: v.mitigation,
            likelihood: v.likelihood,
            impact: v.impact,
            recorded_by: auth.auth.userId,
            recorded_at: rec.at,
          },
          locale,
        )._localization,
      },
      201,
    );
  } catch (err) {
    if (err instanceof RiskAssessmentValidationError) return badRequest("invalid_request", err.message);
    console.error("risk-assessment PUT failed", err);
    return fail(500, "internal_error", "Failed to save the risk judgement.");
  }
});
