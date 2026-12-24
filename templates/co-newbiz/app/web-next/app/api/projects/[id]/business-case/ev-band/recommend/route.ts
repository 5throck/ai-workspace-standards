// POST /api/projects/[id]/business-case/ev-band/recommend — EV/Revenue 밴드 AI
// 추천 초안 (2026-10-19 decider direction). Analyst+ RECOMMENDATION surface for
// the person-only band confirmation: builds an LLM prompt from the brownfield
// subject target (name, latest annual revenue from DART) plus the reference
// screening band and any currently confirmed band, and asks the model to DRAFT
// {min, max, default, rationale, source}. Strict output validation uses the
// SAME rules as the person-only band POST (validateEvBandInput — default inside
// the band, rationale ≥10자, source ≥3자); invalid model output is rejected,
// never coerced, with ONE repair retry feeding the validator's Korean error
// back. THE ENDPOINT WRITES NOTHING — the person reviews/edits/confirms
// through the existing audited band POST (boundary #2: AI output is a
// proposal, never auto-applied). The model is invoked ONLY on this
// person-initiated call; failure degrades to draft: null with an honest note.
import { getDb } from "../../../../../../../../../db/client.ts";
import { formatNumber } from "../../../../../../../lib/format.ts";
import { authenticate, requireBusinessActor } from "../../../../../../../lib/auth.ts";
import { fail, notFound, ok } from "../../../../../../../lib/envelope.ts";
import { completeDetailed, isLlmConfigured } from "../../../../../../../lib/llm.ts";
import { renderPrompt } from "../../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../../../lib/stage-prose.ts";
import {
  ACQUISITION_EV_REVENUE_BAND,
  resolveConfirmedEvBand,
  validateEvBandInput,
} from "../../../../../../../lib/business-case-generator.ts";
import { caseInputsForTarget, listShortlistSubjects } from "../../../../../../../lib/business-case-generator.ts";

/** Extract the first JSON object from a model reply: whole-text → fenced block
 *  → first balanced brace group (string-aware). Same tolerance ladder as the
 *  S2 draft route (design §5.4 #2). */
function extractJsonObject(text: string): Record<string, unknown> | null {
  const attempts: string[] = [text];
  for (const m of text.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/g)) attempts.push(m[1]);
  const start = text.indexOf("{");
  if (start !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === "\\") {
        escaped = true;
        continue;
      }
      if (c === '"') inString = !inString;
      if (inString) continue;
      if (c === "{") depth += 1;
      else if (c === "}") {
        depth -= 1;
        if (depth === 0) {
          attempts.push(text.slice(start, i + 1));
          break;
        }
      }
    }
  }
  for (const a of attempts) {
    try {
      const v = JSON.parse(a) as unknown;
      if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // next attempt
    }
  }
  return null;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "AI band recommendation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db }));
  const project = db
    .query("SELECT id, track, company_id, source_opportunity_id FROM md_project WHERE id = ?")
    .get(id) as
    | { id: string; track: string | null; company_id: string | null; source_opportunity_id: string | null }
    | undefined;
  if (!project) return notFound();

  // Subject target + revenue anchor — the same resolution the BEP route uses.
  // Without a brownfield subject the recommendation has nothing real to anchor
  // on, so it 409s honestly instead of drafting from thin air.
  const subjects = project.source_opportunity_id ? listShortlistSubjects(db, project.source_opportunity_id) : [];
  const picked =
    (project.company_id
      ? subjects.find((t: { companyId: string | null }) => t.companyId === project.company_id)
      : undefined) ??
    subjects[0] ??
    null;
  if (!picked) {
    return fail(
      409,
      "no_subject",
      "No brownfield target — AI band recommendation works only off Short List target revenue.",
    );
  }
  const inputs = caseInputsForTarget(id, { id: picked.id, companyId: picked.companyId });
  const revenueKrwM = inputs.revenueAnchor?.krwM ?? null;
  const revenueSource = inputs.revenueAnchor?.source ?? null;

  const confirmed = resolveConfirmedEvBand(db, id);
  // ── LLM call: only on this person-initiated request; never automatic ──
  let draft: { min: number; max: number; default?: number; rationale: string; source: string } | null = null;
  let llmSource: "llm" | "unavailable" = "unavailable";
  let note: string;
  if (!isLlmConfigured()) {
    note = stageText(outputLocale, "s8", "ev_band.note.unconfigured");
  } else {
    let lastFailure: string | null = null;
    const revenueLine =
      revenueKrwM !== null
        ? `${formatNumber(Math.round(revenueKrwM), "en")} million KRW (${revenueSource})`
        : "unavailable";
    const confirmedLine = confirmed
      ? `${confirmed.min}–${confirmed.max}×${confirmed.default ? ` (default ${confirmed.default}×)` : ""}`
      : "none";
    const rendered = renderPrompt("s8.ev_band_recommend.draft", {
      outputLocale,
      params: {
        targetCompany: picked.name,
        revenueLine,
        referenceBand: `${ACQUISITION_EV_REVENUE_BAND.min}–${ACQUISITION_EV_REVENUE_BAND.max}×`,
        confirmedLine,
      },
    });
    try {
      const res = await completeDetailed(rendered.messages, { maxTokens: 800, agent: rendered.agent });
      const parse = (text: string) => {
        lastFailure = null;
        const parsed = extractJsonObject(text);
        if (!parsed) {
          lastFailure = "No JSON object found in the model reply.";
          return null;
        }
        try {
          return validateEvBandInput({
            min: parsed.min,
            max: parsed.max,
            default: parsed.default ?? undefined,
            rationale: parsed.rationale,
            source: parsed.source,
          });
        } catch (err) {
          lastFailure = err instanceof Error ? err.message : String(err);
          return null;
        }
      };
      let v = parse(res.text);
      if (!v) {
        // One repair retry: feed the failing rule + rejected text back for corrected JSON only.
        const repairPrompt = renderPrompt("s8.ev_band_recommend.repair", {
          outputLocale,
          params: {
            failure: lastFailure ?? "JSON parse failed",
            rejectedText: res.text.slice(0, 1200),
          },
        });
        const repair = await completeDetailed(repairPrompt.messages, {
          maxTokens: 800,
          agent: repairPrompt.agent,
        });
        v = parse(repair.text);
      }
      if (!v) throw new Error(lastFailure ?? "The model reply could not be corrected to satisfy the validation rules.");
      draft = v;
      llmSource = "llm";
      note = stageText(outputLocale, "s8", "ev_band.note.draft");
    } catch (err) {
      note = stageText(outputLocale, "s8", "ev_band.note.failure", {
        reason: err instanceof Error ? err.message.slice(0, 140) : "call failed",
      });
    }
  }
  return ok(
    {
      draft,
      source: llmSource,
      note,
      subject: { id: picked.id, name: picked.name },
      revenue: revenueKrwM !== null ? { krwM: Math.round(revenueKrwM), source: revenueSource } : null,
    },
    200,
  );
}
