// S2 매력도 초안 (ADR-0118) — flow.spec S2 inputs(S1 시장 규모·성장 추정,
// 가치사슬 구조) + 자기 단계 요인(factors_json)만 컨텍스트로 읽는다. 매력도
// 점수 초안을 제안하며, 점수 입력(평가)은 사람의 행위다. 폴백은 점수를
// 위조하지 않는다(다른 화면이 이미 표시하는 발굴 시 초안과 달리 on-demand).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../lib/stage-prose.ts";
import { cagrPromptValue } from "../../../../../lib/sizing-cagr-display.ts";
import { resolveS1Reference } from "../../../../../lib/s1-reference.ts";

interface RecoPayload {
  suggested_score: number | null;
  rationale_draft: string;
  key_evidence: string[];
  cautions: string[];
}

function normalize(raw: Record<string, unknown>): RecoPayload {
  const n = Number(raw.suggested_score);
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
    suggested_score: Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null,
    rationale_draft: String(raw.rationale_draft ?? "")
      .trim()
      .slice(0, 1200),
    key_evidence: strList(raw.key_evidence, 8),
    cautions: strList(raw.cautions, 8),
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  {
    const denied = requireBusinessActor(ctx, "write", {
      viewerMessage: "Attractiveness-draft generation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, ctx, { db });
  const opp = db
    .query(
      "SELECT id, name, market_scope, value_chain_node, rationale, attractiveness_score, factors_json FROM opportunity WHERE id = ?",
    )
    .get(id) as {
    id: string;
    name: string;
    market_scope: string | null;
    value_chain_node: string | null;
    rationale: string | null;
    attractiveness_score: number | null;
    factors_json: string | null;
  } | null;
  if (!opp) return notFound();

  // 매니페스트 (flow.spec S2 inputs): S1 시장 규모·성장 + 가치사슬 + 자기 요인.
  // Design 2026-12-15 D-2: S2 draft reads the opportunity pin first and labels
  // an unpinned industry latest as derived_latest (exploration only).
  let s1 = "S1 market analysis: none";
  const ref = resolveS1Reference(db, id, { purpose: "industry_market", allowDerivedLatest: true });
  const version =
    ref.version_id && ref.payload
      ? { payload: ref.payload, version_no: ref.version_no, derived: ref.derived }
      : undefined;
  if (version) {
    try {
      const m =
        (
          JSON.parse(version.payload) as {
            matrix?: {
              anchor?: { total?: number };
              consistency?: {
                bottomUpCagr?: number;
                bottomUpCagrBasis?: "single" | "last_leg";
                bottomUpCagrBreakPeriod?: string;
                bottomUpCagrLegs?: Array<{ fromPeriod: string; toPeriod: string; cagrPct: number | null }>;
              };
              competitive?: { structure?: string };
            };
          }
        ).matrix ?? {};
      s1 = [
        `S1 baseline: v${version.version_no ?? "?"}${version.derived ? " (latest-version reference, unpinned)" : ""}`,
        `Reference size: ${m.anchor?.total ? `$${m.anchor.total.toFixed(2)}B` : "unknown"}`,
        `CAGR: ${cagrPromptValue(m.consistency)}`,
        m.competitive?.structure ? `Competitive structure: ${m.competitive.structure}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    } catch {
      /* keep default */
    }
  }
  let factors = "Factors: none";
  if (opp.factors_json) {
    try {
      const f = JSON.parse(opp.factors_json) as { opportunity?: string[]; risk?: string[] };
      factors =
        [
          f.opportunity?.length ? `Opportunity factors: ${f.opportunity.join(" / ")}` : "",
          f.risk?.length ? `Risk factors: ${f.risk.join(" / ")}` : "",
        ]
          .filter(Boolean)
          .join("\n") || "Factors: none";
    } catch {
      factors = "Factors: parse failed";
    }
  }
  const manifest = ["S1 market size and growth estimate", "value-chain structure", "opportunity and risk factors"];
  const context = [
    `Opportunity: ${opp.name} / Market: ${opp.market_scope ?? "unset"} / Value chain: ${opp.value_chain_node ?? "unset"} / Discovery rationale: ${opp.rationale ?? "none"}`,
    opp.attractiveness_score != null
      ? `Currently recorded attractiveness: ${opp.attractiveness_score}`
      : "Currently recorded attractiveness: none",
    `\n[S1 market size and growth]\n${s1}`,
    `\n[Factors]\n${factors}`,
  ].join("\n");

  let payload: RecoPayload;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("s3.attractiveness_recommendation", {
      outputLocale,
      params: { context },
    });
    const res = await completeOrFallback(rendered.messages, () => "", {
      maxTokens: 1200,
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
        payload = normalize(raw as Record<string, unknown>);
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s3", "attractiveness.note.llm");
      } else {
        payload = synthesisFallback(opp.attractiveness_score, outputLocale);
        note = stageText(outputLocale, "s3", "attractiveness.note.parse_failed");
      }
    } else {
      payload = synthesisFallback(opp.attractiveness_score, outputLocale);
      note = stageText(outputLocale, "s3", "attractiveness.note.llm_failed");
    }
  } else {
    payload = synthesisFallback(opp.attractiveness_score, outputLocale);
    note = stageText(outputLocale, "s3", "attractiveness.note.unconfigured");
  }

  appendAudit(db, {
    actor: ctx.userId,
    action: "attractiveness_recommendation.generate",
    target: `${id}:${source}`,
    now: new Date().toISOString(),
  });
  return ok({ source, provider, note, manifest, recommendation: payload }, 200);
});

function synthesisFallback(existing: number | null, outputLocale: string): RecoPayload {
  return {
    suggested_score: null,
    rationale_draft:
      existing != null
        ? stageText(outputLocale, "s3", "attractiveness.fallback.with_score", { score: existing })
        : stageText(outputLocale, "s3", "attractiveness.fallback.no_score"),
    key_evidence: [],
    cautions: [stageText(outputLocale, "s3", "attractiveness.fallback.caution")],
  };
}
