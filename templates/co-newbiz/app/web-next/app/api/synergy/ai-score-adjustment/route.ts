// POST /api/synergy/ai-score-adjustment — ADR-0182 Phase 4: on-demand AI draft
// for the score confirm editor on the 시너지 점수 평가 tab. The analysis-time
// LLM adjustment (synergy-pipeline askJsonTracked "s3.synergy_ic") is frozen
// into the stored payload; this route re-proposes a BOUNDED (±10) adjustment
// from the CURRENT evidence (rule factors, shortlist verdicts from the stored
// payload; capability coverage read LIVE from the register via
// readLiveCapabilityCoverage — Amendment 2026-11-12) when the person asks for
// it. Analyst+ initiated (boundary #2); WRITES NOTHING — the response
// pre-fills the confirm editor only, and 확정 저장 remains the human's act.
import { getDb } from "../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../lib/envelope.ts";
import { completeDetailed, isLlmConfigured } from "../../../../lib/llm.ts";
import { renderPrompt } from "../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { stageText } from "../../../../lib/stage-prose.ts";
import { readLiveCapabilityCoverage } from "../../../../lib/capability-gap.ts";

interface StoredFactor {
  key: string;
  label: string;
  value: number | null;
  note: string;
}

interface StoredPayload {
  synergyScore?: number | null;
  synergyRationale?: string | null;
  synergyScoreFactors?: StoredFactor[];
  scoreAdjustment?: { delta: number; reason: string } | null;
  shortList?: Array<{ area: string; verdict: string; reason: string }>;
  opportunity?: { name?: string } | null;
}

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "AI calibration proposals require the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const body = (await request.json().catch(() => null)) as { analysisId?: string } | null;
  const analysisId = typeof body?.analysisId === "string" ? body.analysisId : null;
  if (!analysisId) return badRequest("invalid_request", "analysisId is required.");

  const row = db
    .query(
      `SELECT v.payload, sa.opportunity_id
       FROM synergy_version v JOIN synergy_analysis sa ON sa.id = v.analysis_id
       WHERE v.analysis_id = ? ORDER BY v.version_no DESC LIMIT 1`,
    )
    .get(analysisId) as { payload: string; opportunity_id: string | null } | undefined;
  if (!row) return notFound();
  if (!row.opportunity_id) {
    return ok({
      proposal: null,
      note: stageText(outputLocale, "s3", "synergy_adjustment.note.no_opportunity"),
    });
  }
  let p: StoredPayload | null = null;
  try {
    p = JSON.parse(row.payload) as StoredPayload;
  } catch {
    p = null;
  }
  const score = typeof p?.synergyScore === "number" ? p.synergyScore : null;
  if (!p || score === null) {
    return ok({ proposal: null, note: stageText(outputLocale, "s3", "synergy_adjustment.note.no_score") });
  }

  if (!isLlmConfigured()) {
    return ok({
      proposal: null,
      note: stageText(outputLocale, "s3", "synergy_adjustment.note.unconfigured"),
    });
  }

  const factors = Array.isArray(p.synergyScoreFactors) ? p.synergyScoreFactors : [];
  const factorBlock =
    factors
      .map(
        (f) =>
          `- ${f.key}: ${f.value !== null ? `${f.value}/100` : "not factored (input missing)"}${f.note ? ` — ${f.note}` : ""}`,
      )
      .join("\n") || "- (no factor evidence — this analysis predates per-factor evidence storage)";
  const shortlistBlock =
    (p.shortList ?? [])
      .map(
        (s) =>
          `- ${s.area}: ${s.verdict === "Short List" ? "shortlisted" : s.verdict === "보류" ? "deferred" : s.verdict} — ${s.reason}`,
      )
      .join("\n") || "- (no priority review areas)";
  const applied = p.scoreAdjustment
    ? `LLM adjustment applied at analysis time: ${p.scoreAdjustment.delta > 0 ? "+" : ""}${p.scoreAdjustment.delta} (${p.scoreAdjustment.reason})`
    : "No LLM adjustment applied at analysis time";

  // Design 2026-10-18-synergy-4element-design, Amendment 2026-11-12: the
  // 충족도 prompt input is the LIVE register read (blend of 보유율/필수 충족율
  // via the shared readLiveCapabilityCoverage helper), not the stored payload
  // snapshot — the pipeline stores coverage BEFORE the human 보유 판정 seeds
  // the rows, so the stored value is pre-judgement by design and cannot
  // reflect the work the user has since recorded. "미입력" renders only under
  // the live-null rule (register empty or all-unjudged). The ±10 clamp below
  // and the confirm-editor prefill are unchanged.
  const liveCoverage = readLiveCapabilityCoverage(db, row.opportunity_id);
  const context = [
    `- Opportunity: ${p.opportunity?.name ?? "—"}`,
    `- Rule-based recommended score: ${score}/100`,
    `- ${applied}`,
    "- Factor evidence:",
    factorBlock,
    "- Priority review areas:",
    shortlistBlock,
    `- Required-capability coverage: ${liveCoverage.value !== null ? `${liveCoverage.value}/100` : "not entered"}${liveCoverage.note ? ` — ${liveCoverage.note}` : ""}`,
  ].join("\n");
  const rendered = renderPrompt("s3.synergy_ic.score_adjustment", {
    outputLocale,
    params: { context },
  });

  try {
    const res = await completeDetailed(rendered.messages, {
      maxTokens: 800,
      agent: rendered.agent,
    });
    const text = res.text.replace(/```json|```/g, "");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) {
      return ok({ proposal: null, note: stageText(outputLocale, "s3", "synergy_adjustment.note.invalid_response") });
    }
    const parsed = JSON.parse(text.slice(start, end + 1)) as { adjustment?: unknown; rationale?: unknown };
    const delta =
      typeof parsed.adjustment === "number" ? Math.max(-10, Math.min(10, Math.round(parsed.adjustment))) : null;
    const rationale = typeof parsed.rationale === "string" ? parsed.rationale.trim().slice(0, 500) : "";
    if (delta === null) {
      return ok({
        proposal: null,
        note: stageText(outputLocale, "s3", "synergy_adjustment.note.invalid_value"),
      });
    }
    return ok({
      proposal: { adjustment: delta, rationale },
      note: stageText(outputLocale, "s3", "synergy_adjustment.note.proposal", {
        delta: `${delta > 0 ? "+" : ""}${delta}`,
      }),
    });
  } catch (err) {
    return ok({
      proposal: null,
      note: stageText(outputLocale, "s3", "synergy_adjustment.note.failed", {
        error:
          err instanceof Error
            ? err.message.slice(0, 100)
            : stageText(outputLocale, "s3", "synergy_adjustment.error.call_failed"),
      }),
    });
  }
}
