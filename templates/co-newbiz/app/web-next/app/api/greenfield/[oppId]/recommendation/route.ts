// S5 투자비 검토 요건 LLM 추천 (ADR-0118) — flow.spec S5 inputs(트랙 결정·S1
// 시장 정의·S3 필요 역량·해소 방식·진출전략)만 컨텍스트로 읽는다. 저장(POST
// /api/greenfield/[oppId])은 사람의 행위다. On-demand, 비영속, 결정론 폴백은
// 금액을 위조하지 않는다(항목·근거만 제안, amount는 항상 사람이 입력).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { getCurrentRouteDecision } from "../../../../../../../db/repositories/route-decision.repository.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../lib/stage-prose.ts";
import { parseGapRegister, type GapResolution } from "../../../../../lib/capability-gap.ts";
import { entryStrategyText } from "../../../../../lib/greenfield-entry-strategy.ts";
import { SUB_CATEGORIES, validSubCategory, type SubCategoryKey } from "../../../../../lib/capability-cost-lines.ts";
import { cagrPromptValue } from "../../../../../lib/sizing-cagr-display.ts";
import { classifyStoredVersionGrounding } from "../../../../../lib/s1-grounding.ts";

interface RecoPayload {
  /** sub_category (ADR-0177 slice 1): optional 세부 과목 proposal, kept only when valid under the category; never a price. */
  investment_items: Array<{
    line: string;
    category: "labor" | "opex" | "capex" | "revenue" | "gov_rnd";
    note: string;
    sub_category?: SubCategoryKey;
  }> | null;
  key_evidence: string[];
  cautions: string[];
}

function strList(raw: unknown, max: number): string[] {
  return Array.isArray(raw)
    ? raw
        .map((s) =>
          String(s ?? "")
            .trim()
            .slice(0, 300),
        )
        .filter(Boolean)
        .slice(0, max)
    : [];
}

function normalize(raw: Record<string, unknown>, outputLocale: string): RecoPayload {
  const rows: NonNullable<RecoPayload["investment_items"]> = [];
  if (Array.isArray(raw.investment_items)) {
    for (const item of raw.investment_items as Array<Record<string, unknown>>) {
      const line = String(item?.line ?? "")
        .trim()
        .slice(0, 120);
      if (!line || rows.length >= 20) continue;
      const category = String(item?.category ?? "opex")
        .trim()
        .toLowerCase();
      const CATEGORIES = new Set(["labor", "opex", "capex", "revenue", "gov_rnd"]);
      const cat = (CATEGORIES.has(category) ? category : "opex") as "labor" | "opex" | "capex" | "revenue" | "gov_rnd";
      const sub = String(item?.sub_category ?? "")
        .trim()
        .toLowerCase();
      rows.push({
        line,
        category: cat,
        note:
          String(item?.note ?? "")
            .trim()
            .slice(0, 300) || stageText(outputLocale, "s5", "greenfield_recommendation.note.amount_human"),
        // A sub-category that does not fit the category is dropped, never re-parented.
        ...(validSubCategory(cat, sub) ? { sub_category: sub } : {}),
      });
    }
  }
  return {
    investment_items: rows.length > 0 ? rows : null,
    key_evidence: strList(raw.key_evidence, 8),
    cautions: strList(raw.cautions, 8),
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ oppId: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Capex-item recommendation generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { oppId } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, ctx, { db });
  const opp = db
    .query(
      "SELECT id, name, market_scope, value_chain_node, attractiveness_score, synergy_score, capability_gap_json FROM opportunity WHERE id = ?",
    )
    .get(oppId) as {
    id: string;
    name: string;
    market_scope: string | null;
    value_chain_node: string | null;
    attractiveness_score: number | null;
    synergy_score: number | null;
    capability_gap_json: string | null;
  } | null;
  if (!opp) return notFound();
  const gapRegister = parseGapRegister(opp.capability_gap_json);
  const assessment = db
    .query("SELECT entry_strategy FROM greenfield_assessment WHERE opportunity_id = ? ORDER BY updated_at DESC LIMIT 1")
    .get(oppId) as { entry_strategy: string | null } | undefined;

  // 매니페스트 (flow.spec S5 inputs): S4 트랙 결정 + S1 시장 정의 + S3 필요 역량·해소 방식 + 진출전략
  const s4 = getCurrentRouteDecision(oppId, db) ?? undefined;
  let s1 = "S1 market analysis: none";
  const ind = opp.market_scope
    ? (db.query("SELECT id FROM md_industry WHERE name_ko = ? LIMIT 1").get(opp.market_scope) as
        | { id: string }
        | undefined)
    : undefined;
  const versionRows = ind
    ? (db
        .query(
          `SELECT v.payload FROM market_sizing_version v
         JOIN market_sizing_analysis a ON a.id = v.analysis_id
         WHERE a.industry_id = ? AND a.status = 'completed' AND v.invalidated_at IS NULL
           AND COALESCE(json_extract(v.payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
         ORDER BY v.version_no DESC LIMIT 25`,
        )
        .all(ind.id) as Array<{ payload: string }>)
    : [];
  const version = versionRows.find((v) => classifyStoredVersionGrounding(v.payload).grounded);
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
            };
          }
        ).matrix ?? {};
      s1 = [
        `Reference size: ${m.anchor?.total ? `$${m.anchor.total.toFixed(2)}B` : "unknown"}`,
        `CAGR: ${cagrPromptValue(m.consistency)}`,
      ]
        .filter(Boolean)
        .join("\n");
    } catch {
      /* keep default */
    }
  }
  const resolutionLines = gapRegister.rows
    .filter((r) => r.resolution)
    .map((r) => `- ${r.capability}: ${promptResolutionLabel(r.resolution as GapResolution)}`);
  const s3 = [
    `Synergy score: ${opp.synergy_score ?? "unrated"}`,
    `Attractiveness: ${opp.attractiveness_score ?? "unrated"}`,
    resolutionLines.length > 0
      ? `Capability resolutions:\n${resolutionLines.join("\n")}`
      : "Capability resolutions: not decided yet",
  ].join("\n");
  const manifest = [
    stageText(outputLocale, "s5", "greenfield_recommendation.manifest.track"),
    stageText(outputLocale, "s5", "greenfield_recommendation.manifest.market"),
    stageText(outputLocale, "s5", "greenfield_recommendation.manifest.capability"),
    stageText(outputLocale, "s5", "greenfield_recommendation.manifest.entry"),
  ];
  const context = [
    `Opportunity: ${opp.name} / Market: ${opp.market_scope ?? "unset"} / Value chain: ${opp.value_chain_node ?? "unset"}`,
    `\n[S4 track decision]\n${s4 ? `Track: ${s4.track}${s4.sub_track ? ` / Route: ${s4.sub_track}` : ""}` : "none"}`,
    `\n[S1 market definition]\n${s1}`,
    `\n[S3 required capabilities and resolutions]\n${s3}`,
    `\n[S5 entry strategy]\n${entryStrategyText(assessment?.entry_strategy, outputLocale) || "not written yet"}`,
  ].join("\n");

  let payload: RecoPayload;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("s5.greenfield_recommendation", {
      outputLocale,
      params: {
        subCategoryList: SUB_CATEGORIES.map((d) => `${d.key}(${d.parent})`).join(", "),
        context,
      },
    });
    const res = await completeOrFallback(rendered.messages, () => "", {
      maxTokens: 1600,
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
        payload = normalize(raw as Record<string, unknown>, outputLocale);
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s5", "greenfield_recommendation.note.llm");
      } else {
        payload = synthesis(payloadFallback(s4, outputLocale), manifest, outputLocale);
        note = stageText(outputLocale, "s5", "greenfield_recommendation.note.parse_failed");
      }
    } else {
      payload = synthesis(payloadFallback(s4, outputLocale), manifest, outputLocale);
      note = stageText(outputLocale, "s5", "greenfield_recommendation.note.llm_failed");
    }
  } else {
    payload = synthesis(payloadFallback(s4, outputLocale), manifest, outputLocale);
    note = stageText(outputLocale, "s5", "greenfield_recommendation.note.unconfigured");
  }

  appendAudit(db, {
    actor: ctx.userId,
    action: "greenfield_recommendation.generate",
    target: `${oppId}:${source}`,
    now: new Date().toISOString(),
  });
  return ok({ source, provider, note, manifest, recommendation: payload }, 200);
});

function promptResolutionLabel(v: GapResolution): string {
  switch (v) {
    case "build":
      return "in-house build";
    case "partner":
      return "partnership";
    case "hire":
      return "talent hire";
    default:
      return "equity investment";
  }
}

function payloadFallback(
  s4: { track: string; sub_track: string | null; total_score: number | null } | undefined,
  outputLocale: string,
): { keyEvidence: string[] } {
  return {
    keyEvidence: [
      stageText(outputLocale, "s5", "greenfield_recommendation.fallback.track", {
        track: s4?.track ?? "none",
        route: s4?.sub_track ? ` (${s4.sub_track})` : "",
      }),
    ],
  };
}

function synthesis(fb: { keyEvidence: string[] }, manifest: string[], outputLocale: string): RecoPayload {
  return {
    investment_items: null,
    key_evidence: fb.keyEvidence,
    cautions: [
      stageText(outputLocale, "s5", "greenfield_recommendation.fallback.caution", {
        manifest: manifest.join(", "),
      }),
    ],
  };
}
