// S7 — 제외 (Exclusion Reasons 기록).
import { getDb } from "../../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../../db/lib/access-control.ts";
import { authenticate, humanOnlyDenied, requireBusinessActor } from "../../../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../../../lib/envelope.ts";
import { notSelectedResponse } from "../../../../../../../lib/selected-guard.ts";
import { resolveRequestLocale } from "../../../../../../../lib/request-locale.ts";
import {
  overlayBrownfieldTargetRow,
  replaceBrownfieldTargetLocalizedSource,
} from "../../../../../../../lib/localization/s5-s7.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../../../lib/localization/enqueue.ts";

const now = () => new Date().toISOString();

export async function POST(request: Request, { params }: { params: Promise<{ oppId: string; targetId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Exclusion requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId, targetId } = await params;
  const body = (await request.json().catch(() => null)) as { reason?: string; gate_evaluation_id?: string } | null;
  const reason = body?.reason?.trim();
  if (!reason) return badRequest("invalid_request", "Exclusion reason is required.");
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  // ADR-0097 back-compat: optional provenance link to the S6/S7 committee
  // deliberation that proposed this exclusion (0066 nullable column).
  const gateEvaluationId = body?.gate_evaluation_id?.trim() || null;
  if (gateEvaluationId && !db.query("SELECT id FROM gate_evaluation WHERE id = ?").get(gateEvaluationId)) {
    return badRequest(
      "invalid_request",
      "gate_evaluation_id does not exist — check the gate_evaluation of the committee session.",
    );
  }
  const existing = db
    .query("SELECT id, status FROM brownfield_target WHERE id = ? AND opportunity_id = ?")
    .get(targetId, oppId) as { id: string; status: string } | undefined;
  if (!existing) return notFound();
  // Short List promotion is a person's decision; only a web session may undo it by excluding.
  if (existing.status === "shortlisted") {
    const denied = humanOnlyDenied(auth.auth, "Excluding a Short List candidate is a human act in a web session.");
    if (denied) return denied;
  }
  // N2 (owner decision 2026-11-17): S6 writes presuppose a selected opportunity.
  const selectionDenied = notSelectedResponse(db, oppId);
  if (selectionDenied) return selectionDenied;
  const nowIso = now();
  db.transaction(() => {
    db.run(
      "UPDATE brownfield_target SET status = 'excluded', exclusion_reason = ?, rank = NULL, gate_evaluation_id = COALESCE(?, gate_evaluation_id), content_locale = ?, updated_at = ? WHERE id = ?",
      [reason, gateEvaluationId, locale, nowIso, targetId],
    );
    const saved = db.query("SELECT * FROM brownfield_target WHERE id = ?").get(targetId) as
      | Record<string, unknown>
      | undefined;
    if (saved) {
      saved.content_locale = locale;
      replaceBrownfieldTargetLocalizedSource(db, saved, locale, auth.auth.userId, nowIso);
    }
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "brownfield_target",
      entityId: targetId,
      sourceLocale: locale,
      createdBy: auth.auth.userId,
    });
  } catch (err) {
    console.warn(
      `[targets] eager localization enqueue failed for ${targetId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "brownfield_target.exclude",
    target: `${oppId}:${targetId}`,
    now: nowIso,
  });
  const saved = db.query("SELECT * FROM brownfield_target WHERE id = ?").get(targetId) as
    | Record<string, unknown>
    | undefined;
  return ok(saved ? overlayBrownfieldTargetRow(saved, locale, db) : saved, 200);
}
