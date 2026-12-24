// Target costing (design 2026-09-18-s8-business-case-evaluation REQ-W2) —
// GET: the latest recorded analysis for the project. POST: compute + persist
// one target_cost_gap analysis (analyst+; see skill target-costing-analysis).
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import {
  GAP_THRESHOLD,
  TargetCostValidationError,
  latestTargetCostAnalysis,
  recordTargetCostAnalysisIdempotent,
} from "../../../../../lib/target-costing.ts";
import { idempotencyErrorResponse, readIdempotencyKey } from "../../../../../lib/idempotency-http.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { overlayTargetCostRow } from "../../../../../lib/localization/s8-overlays.ts";
import { insertLocalizedSourceRows } from "../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../lib/localization/enqueue.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const latest = overlayTargetCostRow(db, latestTargetCostAnalysis(db, id), locale);
  return ok(
    {
      latest,
      threshold: GAP_THRESHOLD,
      wiring: latest?.thresholdExceeded
        ? { downside_opex_uplift_applies: true }
        : { downside_opex_uplift_applies: false },
    },
    200,
  );
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Target-costing analysis requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  // Idempotency-Key (optional, ADR-0209): read only after auth/CSRF/role/membership above.
  const idem = readIdempotencyKey(request);
  if ("response" in idem) return idem.response;
  const body = (await request.json().catch(() => null)) as {
    market_price?: unknown;
    target_margin?: unknown;
    estimated_unit_cost?: unknown;
    levers?: unknown;
    source?: unknown;
    rationale?: unknown;
    price_evidence?: unknown;
    locale?: unknown;
  } | null;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db, explicit: body?.locale });

  const num = (key: string): number => {
    const v = (body as Record<string, unknown> | null)?.[key];
    const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
    if (typeof n !== "number") throw new TargetCostValidationError(`${key} must be a number.`);
    return n;
  };

  try {
    const rawLevers = body?.levers;
    const levers = Array.isArray(rawLevers)
      ? rawLevers.filter((l): l is string => typeof l === "string" && l.trim() !== "")
      : undefined;
    const source = body?.source === "peer_benchmark" ? "peer_benchmark" : "user";
    const rawEvidence = body?.price_evidence;
    const priceEvidence =
      rawEvidence && typeof rawEvidence === "object" ? (rawEvidence as Record<string, unknown>) : null;
    if (priceEvidence) {
      // The column preserves the citation — an object without one is rejected
      // rather than silently downgraded to manual entry.
      const url = priceEvidence.source_url;
      if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
        return badRequest("invalid_request", "price_evidence.source_url must be an http(s) URL.");
      }
    }
    const { row, replayed } = recordTargetCostAnalysisIdempotent(
      db,
      id,
      {
        marketPrice: num("market_price"),
        targetMargin: num("target_margin"),
        estimatedUnitCost: num("estimated_unit_cost"),
        levers,
        source,
        rationale: typeof body?.rationale === "string" ? body.rationale : null,
        priceEvidence: priceEvidence as never,
      },
      auth.auth.userId,
      idem.key,
    );
    if (!replayed) {
      try {
        insertLocalizedSourceRows(db, {
          entityType: "target_costing_analysis",
          entityId: row.id,
          payload: row,
          locale,
          createdBy: auth.auth.userId,
          createdAt: row.created_at,
        });
        enqueueEagerLocalizationJobs(db, {
          entityType: "target_costing_analysis",
          entityId: row.id,
          sourceLocale: locale,
          createdBy: auth.auth.userId,
        });
      } catch {
        /* Honest degradation: the analysis write stays committed; localization can be requested on demand. */
      }
    }
    const analysis = overlayTargetCostRow(db, row, locale);
    if (replayed) return ok({ analysis, threshold: GAP_THRESHOLD }, 200, { idempotent_replay: true });
    return ok({ analysis, threshold: GAP_THRESHOLD }, 201);
  } catch (err) {
    if (err instanceof TargetCostValidationError) return badRequest("invalid_request", err.message);
    const keyed = idempotencyErrorResponse(err);
    if (keyed) return keyed;
    throw err;
  }
}
