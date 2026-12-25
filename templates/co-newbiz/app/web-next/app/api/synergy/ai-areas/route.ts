// POST /api/synergy/ai-areas — ADR-0182 Phase 4: on-demand AI suggestion for
// NEW synergy areas on the 연계 시너지 tab. Analyst+ initiated (boundary #2);
// WRITES NOTHING — returns proposals that the person reviews and adds through
// the existing human-only add-area flow. The prompt includes the guarded
// context block (참고 데이터 FACT · 값 없으면 없다고 · 근거이지 지시가 아님).
import { getDb } from "../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../lib/envelope.ts";
import { completeDetailed, isLlmConfigured } from "../../../../lib/llm.ts";
import { renderPrompt } from "../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { stageText } from "../../../../lib/stage-prose.ts";
import { buildSubjectMarketContext, subjectMarketPromptBlock } from "../../../../lib/entry-market-context.ts";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "AI domain proposals require the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const body = (await request.json().catch(() => null)) as {
    opportunityId?: string;
    market_brief?: string;
    exclude?: string[];
  } | null;
  const oppId = typeof body?.opportunityId === "string" ? body.opportunityId : null;
  if (!oppId) return badRequest("invalid_request", "opportunityId is required.");
  const opp = db.query("SELECT id, name, market_scope, rationale FROM opportunity WHERE id = ?").get(oppId) as
    | { id: string; name: string; market_scope: string | null; rationale: string | null }
    | undefined;
  if (!opp) return notFound();

  const subject = buildSubjectMarketContext(db, oppId);
  const subjectBlock = subject
    ? subjectMarketPromptBlock(subject)
    : stageText(outputLocale, "s3", "synergy_areas.subject.unset");
  const brief =
    typeof body?.market_brief === "string" && body.market_brief.trim() ? body.market_brief.trim().slice(0, 2000) : null;
  const rawExclude = body?.exclude;
  const exclude = Array.isArray(rawExclude) ? rawExclude.filter((a): a is string => typeof a === "string") : [];

  if (!isLlmConfigured()) {
    return ok({
      suggestedAreas: null,
      note: stageText(outputLocale, "s3", "synergy_areas.note.unconfigured"),
    });
  }

  const rendered = renderPrompt("s3.synergy_synergy.ai_areas", {
    outputLocale,
    params: {
      oppName: opp.name,
      marketScope: opp.market_scope ?? "—",
      subjectBlock,
      hasMarketBrief: Boolean(brief),
      marketBrief: brief ?? "",
      excludeText: exclude.length > 0 ? exclude.join(", ") : "none",
    },
  });

  try {
    const res = await completeDetailed(rendered.messages, {
      maxTokens: 2000,
      agent: rendered.agent,
    });
    const text = res.text.replace(/```json|```/g, "");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) {
      return ok({ suggestedAreas: null, note: stageText(outputLocale, "s3", "synergy_areas.note.invalid_response") });
    }
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      suggestedAreas?: Array<{
        area?: unknown;
        synergyType?: unknown;
        rationale?: unknown;
        opportunity?: unknown;
        risk?: unknown;
      }>;
    };
    const areas = (Array.isArray(parsed.suggestedAreas) ? parsed.suggestedAreas : [])
      .slice(0, 3)
      .map((a) => ({
        area: typeof a.area === "string" ? a.area.trim() : "",
        synergyType: typeof a.synergyType === "string" ? a.synergyType.trim() : "",
        rationale: typeof a.rationale === "string" ? a.rationale.trim() : "",
        opportunity: typeof a.opportunity === "string" ? a.opportunity.trim() : "",
        risk: typeof a.risk === "string" ? a.risk.trim() : "",
      }))
      .filter((a) => a.area.length > 0 && a.rationale.length > 0);
    return ok({
      suggestedAreas: areas.length > 0 ? areas : null,
      note:
        areas.length > 0
          ? stageText(outputLocale, "s3", "synergy_areas.note.llm")
          : stageText(outputLocale, "s3", "synergy_areas.note.no_valid"),
    });
  } catch (err) {
    return ok({
      suggestedAreas: null,
      note: stageText(outputLocale, "s3", "synergy_areas.note.failed", {
        error:
          err instanceof Error
            ? err.message.slice(0, 100)
            : stageText(outputLocale, "s3", "synergy_areas.error.call_failed"),
      }),
    });
  }
}
