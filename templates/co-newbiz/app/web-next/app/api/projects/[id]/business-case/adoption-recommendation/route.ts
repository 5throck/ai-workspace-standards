// S8 채택 권고 (ADR-0118) — 자기 단계(6개 case + 킬크라이어리아)만 컨텍스트로
// 읽는다. 채택할 case와 "무엇이 바꾸면 뒤집히는가" 초안을 제안하며, 채택
// (adopt API)은 사람의 행위다. 폴백은 결정론 RECOMMENDED(market_forward 진행
// 1차 기준)를 그대로 echo한다 — 위조가 아니라 기존 산출물의 인용.
import { withRouteRefusalAudit } from "../../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { listBusinessCases } from "../../../../../../lib/business-case.ts";
import { visibleProject } from "../../../../../../lib/project-visibility.ts";
import { authenticate } from "../../../../../../lib/auth.ts";
import { forbidden, notFound, ok } from "../../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../../lib/llm.ts";
import { investUncertaintyApplies } from "../../../../../../lib/investment-uncertainty-applies.ts";
import { buildInvestUncertainty, investUncertaintyBriefText } from "../../../../../../lib/investment-uncertainty-s8.ts";
import { route } from "../../../../../../lib/route.ts";
import type { Locale } from "../../../../../../i18n/config.ts";
import { renderPrompt } from "../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../../lib/stage-prose.ts";

interface RecoPayload {
  recommended_model_id: string | null;
  rationale_draft: string;
  what_would_change: string | null;
  key_evidence: string[];
  cautions: string[];
}

function normalize(raw: Record<string, unknown>, validIds: Set<string>): RecoPayload {
  const id = String(raw.recommended_model_id ?? "").trim();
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
    recommended_model_id: validIds.has(id) ? id : null,
    rationale_draft: String(raw.rationale_draft ?? "")
      .trim()
      .slice(0, 1500),
    what_would_change:
      String(raw.what_would_change ?? "")
        .trim()
        .slice(0, 1000) || null,
    key_evidence: strList(raw.key_evidence, 8),
    cautions: strList(raw.cautions, 8),
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Adoption-recommendation generation requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, ctx, { db }));

  // 매니페스트 (자기 단계): 6개 case + 킬크라이어리아 상태
  // Excluded-target cases (dropped from the Short List) never reach the LLM prompt,
  // the deterministic echo, or the recommended_model_id validation set: listBusinessCases filters them at the source (ADR-0206).
  const { cases, adoption } = listBusinessCases(id);
  if (cases.length === 0) return notFound();
  const adoptionRow = adoption;
  const kills = db
    .query(
      `SELECT criterion_id, action, outcome FROM (
         SELECT criterion_id, action, outcome,
                ROW_NUMBER() OVER (PARTITION BY criterion_id ORDER BY evaluated_at DESC, id DESC) AS rn
         FROM kill_criteria_evaluation WHERE project_id = ?
       ) WHERE rn = 1`,
    )
    .all(id) as Array<{ criterion_id: string; action: string; outcome: string }>;
  const caseLines = cases.slice(0, 8).map((c) => {
    const sims = c.simulations?.slice(0, 3) ?? [];
    const npv = sims
      .map((s) => `${s.percentile ?? "?"}: ${s.npv_krw_m != null ? Math.round(s.npv_krw_m) : "?"}`)
      .join(", ");
    return `- id=${c.id} ${c.name} (${c.kind}${c.scenario ? `, ${c.scenario}` : ""}${c.variant ? `, ${c.variant}` : ""})${c.recommended ? " [deterministic RECOMMENDED]" : ""}${c.adopted ? " [adopted]" : ""}${npv ? ` NPV ${npv}` : ""}`;
  });
  const fullManifest = [
    stageText(outputLocale, "s8", "adoption.manifest.cases"),
    stageText(outputLocale, "s8", "adoption.manifest.kill_criteria"),
    stageText(outputLocale, "s8", "adoption.manifest.adoption_status"),
    stageText(outputLocale, "s8", "adoption.manifest.investment_uncertainty"),
  ];

  const manifest = investUncertaintyApplies(db, id) ? fullManifest : fullManifest.slice(0, -1);
  let investLine: string | null = null;
  if (investUncertaintyApplies(db, id)) {
    try {
      investLine = investUncertaintyBriefText(buildInvestUncertainty(db, id, outputLocale), outputLocale);
    } catch {
      investLine = stageText(outputLocale, "s8", "adoption.manifest.investment_summary_failed");
    }
  }

  let payload: RecoPayload;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  const recommendedCase = cases.find((c) => c.recommended);
  if (isLlmConfigured()) {
    const killsBlock =
      kills.length > 0 ? kills.map((k) => `- ${k.criterion_id}: ${k.action} → ${k.outcome}`).join("\n") : "None";
    const adoptionBlock = adoptionRow ? `${adoptionRow.modelId} (adopted by ${adoptionRow.adoptedBy})` : "Not adopted";
    const rendered = renderPrompt("s8.business_case_adoption", {
      outputLocale,
      params: {
        caseBlock: caseLines.join("\n"),
        killsBlock,
        hasInvest: investLine !== null,
        investBlock: investLine ?? "",
        adoptionBlock,
      },
    });
    const res = await completeOrFallback(rendered.messages, () => "", {
      maxTokens: 1800,
      agent: rendered.agent,
    });
    if (res.source === "llm") {
      const start = res.text.indexOf("{");
      const end = res.text.lastIndexOf("}");
      let raw: unknown = null;
      if (start !== -1 && end > start) {
        try {
          raw = JSON.parse(res.text.slice(start, end + 1)) as unknown;
        } catch {
          raw = null;
        }
      }
      if (raw) {
        payload = normalize(raw as Record<string, unknown>, new Set(cases.map((c) => c.id)));
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s8", "adoption.note.llm_proposal");
      } else {
        payload = echoRecommended(recommendedCase, adoptionRow, outputLocale);
        note = stageText(outputLocale, "s8", "adoption.note.parse_failed");
      }
    } else {
      payload = echoRecommended(recommendedCase, adoptionRow, outputLocale);
      note = stageText(outputLocale, "s8", "adoption.note.llm_failed");
    }
  } else {
    payload = echoRecommended(recommendedCase, adoptionRow, outputLocale);
    note = stageText(outputLocale, "s8", "adoption.note.llm_unconfigured");
  }

  appendAudit(db, {
    actor: ctx.userId,
    action: "adoption_recommendation.generate",
    target: `${id}:${source}`,
    now: new Date().toISOString(),
  });
  return ok({ source, provider, note, manifest, recommendation: payload }, 200);
});

function echoRecommended(
  recommendedCase: { id: string; name: string; scenario: string | null; variant: string } | undefined,
  adoptionRow: { modelId: string; adoptedBy: string } | null,
  outputLocale: Locale,
): RecoPayload {
  const caseLabel = recommendedCase
    ? `${recommendedCase.name}${recommendedCase.scenario ? `, ${recommendedCase.scenario}` : ""}`
    : "";
  return {
    recommended_model_id: recommendedCase?.id ?? null,
    rationale_draft: recommendedCase
      ? stageText(outputLocale, "s8", "adoption.fallback.rationale_with_case", { case: caseLabel })
      : stageText(outputLocale, "s8", "adoption.fallback.rationale_no_case"),
    what_would_change: null,
    key_evidence: [
      adoptionRow
        ? stageText(outputLocale, "s8", "adoption.fallback.already_adopted", {
            modelId: adoptionRow.modelId,
            adoptedBy: adoptionRow.adoptedBy,
          })
        : stageText(outputLocale, "s8", "adoption.fallback.not_adopted"),
    ],
    cautions: [stageText(outputLocale, "s8", "adoption.fallback.caution")],
  };
}
