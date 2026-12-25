// POST /api/synergy/analyses/[id]/rescore — ADR-0182 (2026-10-18 decider
// request): converts a legacy 4-factor stored payload to the current scoring
// scheme without a full pipeline rerun. Appends a NEW analysis version
// (append-only) and re-records the opportunity recommendation under the rerun
// rule (a changed score invalidates the person's confirmation). Analyst+
// initiated; the LLM adjustment stays ±10-bounded and draft-grade.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, notFound, ok } from "../../../../../../lib/envelope.ts";
import { rescoreLatestVersion, type RescoreError } from "../../../../../../lib/synergy-rescore.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../../lib/stage-prose.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Framework-switch recalculation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, ctx, { db });
  if (!db.query("SELECT id FROM synergy_analysis WHERE id = ?").get(id)) return notFound();
  try {
    const result = await rescoreLatestVersion(db, id, ctx.userId, { outputLocale });
    appendAudit(db, {
      actor: ctx.userId,
      action: "synergy.rescore",
      target: `${id}:v${result.versionNo}`,
      now: new Date().toISOString(),
    });
    return ok(
      {
        ...result,
        message: stageText(outputLocale, "s3", "synergy.rescore.message", {
          versionNo: result.versionNo,
          score: result.score ?? stageText(outputLocale, "s3", "synergy.score.unavailable"),
          method: result.method,
        }),
      },
      201,
    );
  } catch (err) {
    const code = err instanceof Error ? (err.message as RescoreError) : "";
    if (code === "ANALYSIS_NOT_FOUND") return notFound();
    if (code === "NO_OPPORTUNITY")
      return fail(
        400,
        "no_opportunity",
        "An analysis without a linked opportunity cannot be recalculated — link an opportunity first.",
      );
    if (code === "NO_LATEST_VERSION")
      return fail(400, "no_latest_version", "No stored dispersion results — complete the analysis first.");
    return fail(
      500,
      "rescore_failed",
      `Recalculation failed — ${err instanceof Error ? err.message.slice(0, 120) : "unknown error"}`,
    );
  }
}
