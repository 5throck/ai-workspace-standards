// GET/POST /api/projects/[id]/ic-review-steps — the S11 투자심사 procedure
// steps (entity-ic-review 1~5, group-investment-review 1~5) with their status
// from the ledgers of record (lib/ic-review-steps). GET is the step strip the
// IC screen renders; POST takes one action:
//   { action: "record", procedure, step_id, payload?, evidence_ref? }
//   { action: "snapshot_ic_memo", note? }            → step 3 memo + hash
//   { action: "draft_insight_review" }               → step 4.5 LLM draft (NOT persisted — the person records it)
//   { action: "attach_decision_deck" }               → step 4.6: briefing pack built, hashed, recorded
// Derived steps (AI RAG proposal, gate decisions) are refused here — their
// own ledgers remain authoritative. Analyst+, audited ic_review_step.recorded;
// members only (FR-SEC-01). Nothing here gates: open steps feed the GO-gap
// warning the person must answer with a rationale (boundary #2).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, humanOnlyDenied, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../lib/envelope.ts";
import { route } from "../../../../../lib/route.ts";
import {
  attachDecisionDeck,
  buildIcMemo,
  IcReviewStepError,
  icReviewStepsView,
  insightFallback,
  recordIcReviewStep,
  snapshotIcMemo,
  type IcProcedure,
} from "../../../../../lib/ic-review-steps.ts";
import { completeOrFallback } from "../../../../../lib/llm.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../lib/stage-prose.ts";

interface InsightDraft {
  synthesis: string;
  tensions: string[];
  open_questions: string[];
  recommendation_note: string;
}

function normalizeInsight(raw: Record<string, unknown>): InsightDraft {
  const strList = (arr: unknown, max: number) =>
    Array.isArray(arr)
      ? arr
          .map((s) =>
            String(s ?? "")
              .trim()
              .slice(0, 300),
          )
          .filter(Boolean)
          .slice(0, max)
      : [];
  return {
    synthesis: String(raw.synthesis ?? "")
      .trim()
      .slice(0, 2000),
    tensions: strList(raw.tensions, 8),
    open_questions: strList(raw.open_questions, 8),
    recommendation_note: String(raw.recommendation_note ?? "")
      .trim()
      .slice(0, 1000),
  };
}

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db: getDb() }));
  return ok(icReviewStepsView(getDb(), id, outputLocale), 200);
});

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Investment-review procedure step records require the analyst role or higher.",
  });
  if (denied) return denied;
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.action !== "draft_insight_review") {
    const denied = humanOnlyDenied(auth.auth, "Recording an investment-review step is a human act in a web session.");
    if (denied) return denied;
  }
  const db = getDb();
  const outputLocale = resolveOutputLocale(
    await resolveRequestLocale(request, auth.auth, {
      db,
      explicit: typeof body?.locale === "string" ? body.locale : null,
    }),
  );
  try {
    if (body?.action === "snapshot_ic_memo") {
      const row = snapshotIcMemo(
        db,
        id,
        auth.auth.userId,
        typeof body.note === "string" ? body.note : null,
        outputLocale,
      );
      return ok(row, 201);
    }
    if (body?.action === "attach_decision_deck") {
      const { row, pack, pack_hash } = attachDecisionDeck(db, id, auth.auth.userId, outputLocale);
      return ok({ record: row, pack_hash, pack }, 201);
    }
    if (body?.action === "draft_insight_review") {
      // Step 4.5 — an LLM DRAFT over the memo context (insight-synthesis); never
      // persisted here: the person reads it and records 4.5 with their own note.
      const view = icReviewStepsView(db, id, outputLocale);
      const { memo } = buildIcMemo(db, id);
      const context = JSON.stringify(memo, null, 1).slice(0, 8000);
      const fallback = () => JSON.stringify(insightFallback(view, memo, outputLocale));
      const rendered = renderPrompt("s11.integrated_insight", { outputLocale, params: { context } });
      const res = await completeOrFallback(rendered.messages, fallback, {
        maxTokens: 1800,
        agent: rendered.agent,
      });
      let draft: InsightDraft;
      let note: string;
      if (res.source === "llm") {
        const start = res.text.indexOf("{");
        const end = res.text.lastIndexOf("}");
        let raw: Record<string, unknown> | null = null;
        if (start !== -1 && end > start) {
          try {
            raw = JSON.parse(res.text.slice(start, end + 1)) as Record<string, unknown>;
          } catch {
            raw = null;
          }
        }
        draft = raw ? normalizeInsight(raw) : insightFallback(view, memo, outputLocale);
        note = raw
          ? stageText(outputLocale, "s11", "integrated_insight.note.llm")
          : stageText(outputLocale, "s11", "integrated_insight.note.parse_failed");
      } else {
        draft = insightFallback(view, memo, outputLocale);
        note = stageText(outputLocale, "s11", "integrated_insight.note.unconfigured");
      }
      appendAudit(db, {
        actor: auth.auth.userId,
        action: "ic_insight_draft.generate",
        target: `${id}:${res.source}`,
        now: new Date().toISOString(),
      });
      return ok({ source: res.source, provider: res.provider, note, draft }, 200);
    }
    if (body?.action === "record") {
      const procedure = body.procedure as IcProcedure;
      const stepId = typeof body.step_id === "string" ? body.step_id : "";
      const payload =
        body.payload && typeof body.payload === "object" ? (body.payload as Record<string, unknown>) : null;
      const row = recordIcReviewStep(db, {
        projectId: id,
        procedure,
        stepId,
        payload,
        evidenceRef: typeof body.evidence_ref === "string" ? body.evidence_ref : null,
        by: auth.auth.userId,
        contentLocale: outputLocale,
      });
      return ok(row, 201);
    }
    return badRequest(
      "invalid_action",
      "action must be one of: record | snapshot_ic_memo | draft_insight_review | attach_decision_deck.",
    );
  } catch (err) {
    if (err instanceof IcReviewStepError) return badRequest("invalid_request", err.message);
    throw err;
  }
});
