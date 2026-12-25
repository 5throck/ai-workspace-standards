// S4 LLM route recommendation — the decision-support side of boundary #2
// (CLAUDE.md amendment 2026-09-11): the FINAL decision (track, route, intent,
// 5-criteria scoring) is recorded by a human in POST /route-decision; this
// endpoint only DRAFTS a proposal from the S1~S3 artifacts already in the DB
// plus the deterministic track advisory (ADR-0104). Nothing is persisted —
// every click regenerates, and the response carries its source ("llm" |
// "synthesis") so the UI can label provenance. Without an LLM configured (or
// when the LLM output fails parsing/normalization) the deterministic
// synthesis echoes the advisory signals and never fabricates 5-criteria
// scores — drafting scores is the LLM's or the human's job, not a template's.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { computeTrackAdvisory, type TrackAdvisory } from "../../../../../lib/track-advisory.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { notSelectedResponse } from "../../../../../lib/selected-guard.ts";
import { completeOrFallback, isLlmConfigured } from "../../../../../lib/llm.ts";
import { route } from "../../../../../lib/route.ts";
import { formatPct } from "../../../../../lib/format.ts";
import { renderPrompt } from "../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../lib/stage-prose.ts";
import { cagrPromptValue } from "../../../../../lib/sizing-cagr-display.ts";
import { resolveS1Reference } from "../../../../../lib/s1-reference.ts";

const TRACKS = ["greenfield", "brownfield"] as const;
const GF_SUB = ["existing_business_rbd", "intra_venture"] as const;
const BF_SUB = [
  "m_and_a",
  "jv",
  "strategic_investment",
  "minority_investment",
  "partnership",
  "rbd",
  "corporate_venture",
] as const;
const INTENTS = ["integration", "capability_access"] as const;
const CRITERIA = [
  "control_need",
  "capability_criticality",
  "market_uncertainty",
  "integration_capacity",
  "speed_to_capability",
] as const;

interface RecoDraft {
  track: (typeof TRACKS)[number];
  sub_track: string | null;
  intent: string | null;
  confidence: string | null;
  scores: Array<{ criterion: string; score: number; evidence_note: string }> | null;
  rationale_draft: string;
  alternatives_draft: string | null;
  key_evidence: string[];
  cautions: string[];
}

function strList(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) =>
      String(s ?? "")
        .trim()
        .slice(0, 300),
    )
    .filter((s) => s !== "")
    .slice(0, max);
}

/** Whitelist-clamp the LLM's JSON into a RecoDraft — never trusted raw. */
function normalizeReco(raw: Record<string, unknown>, advisory: TrackAdvisory): RecoDraft {
  const rawTrack = String(raw.track ?? "");
  const track = (TRACKS as readonly string[]).includes(rawTrack)
    ? (rawTrack as RecoDraft["track"])
    : advisory.recommendedTrack !== "neutral"
      ? advisory.recommendedTrack
      : advisory.greenfieldScore >= advisory.brownfieldScore
        ? "greenfield"
        : "brownfield";
  const subWhitelist = track === "greenfield" ? GF_SUB : BF_SUB;
  const rawSub = String(raw.sub_track ?? "").trim();
  const subTrack = (subWhitelist as readonly string[]).includes(rawSub) ? rawSub : null;
  const rawIntent = String(raw.intent ?? "").trim();
  const intent = (INTENTS as readonly string[]).includes(rawIntent) ? rawIntent : null;
  const rawConfidence = String(raw.confidence ?? "")
    .trim()
    .toLowerCase();
  const confidence = ["high", "medium", "low"].includes(rawConfidence) ? rawConfidence : null;

  const seen = new Set<string>();
  const scores: RecoDraft["scores"] = [];
  if (Array.isArray(raw.scores)) {
    for (const item of raw.scores as Array<Record<string, unknown>>) {
      const criterion = String(item?.criterion ?? "").trim();
      const score = Number(item?.score);
      if (!(CRITERIA as readonly string[]).includes(criterion) || seen.has(criterion)) continue;
      if (!Number.isInteger(score) || score < 1 || score > 3) continue;
      seen.add(criterion);
      scores.push({
        criterion,
        score,
        evidence_note:
          String(item?.evidence_note ?? "")
            .trim()
            .slice(0, 500) || "[[needs_verification]]",
      });
    }
  }

  return {
    track,
    sub_track: subTrack,
    intent,
    confidence,
    scores: scores.length > 0 ? scores : null,
    rationale_draft: String(raw.rationale_draft ?? "")
      .trim()
      .slice(0, 2000),
    alternatives_draft:
      String(raw.alternatives_draft ?? "")
        .trim()
        .slice(0, 1000) || null,
    key_evidence: strList(raw.key_evidence, 8),
    cautions: strList(raw.cautions, 8),
  };
}

/** No-LLM (or unparseable-LLM) path — advisory echo, no fabricated scores. */
function synthesisReco(advisory: TrackAdvisory, oppName: string, why: string, outputLocale: string): RecoDraft {
  const track =
    advisory.recommendedTrack !== "neutral"
      ? advisory.recommendedTrack
      : advisory.greenfieldScore >= advisory.brownfieldScore
        ? "greenfield"
        : "brownfield";
  return {
    track,
    sub_track: null,
    intent: null,
    confidence: "low",
    scores: null,
    rationale_draft: stageText(outputLocale, "s4", "route_recommendation.fallback.rationale", {
      track,
      greenfield: advisory.greenfieldScore,
      brownfield: advisory.brownfieldScore,
      name: oppName,
    }),
    alternatives_draft: null,
    key_evidence: advisory.signals.map((s) => `${s.label}: ${s.note}`),
    cautions: [...advisory.reReviewTriggers, why],
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  {
    const denied = requireBusinessActor(ctx, "write", {
      viewerMessage: "LLM recommendation generation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, ctx, { db });
  const opp = db
    .query(
      "SELECT id, name, market_scope, value_chain_node, rationale, attractiveness_score, synergy_score, market_size_krw_m, growth_rate FROM opportunity WHERE id = ?",
    )
    .get(id) as {
    id: string;
    name: string;
    market_scope: string | null;
    value_chain_node: string | null;
    rationale: string | null;
    attractiveness_score: number | null;
    synergy_score: number | null;
    market_size_krw_m: number | null;
    growth_rate: number | null;
  } | null;
  if (!opp) return notFound();
  // S4 화면과 동일한 전제 — 선별(selected)된 기회만 결정 작업의 대상이다.
  // N2 (owner decision 2026-11-17): server-side selection enforcement — 409 not_selected, not a 400.
  const selectionDenied = notSelectedResponse(db, id);
  if (selectionDenied) return selectionDenied;

  const advisory = computeTrackAdvisory(db, id, outputLocale);

  // S1 근거 — 기회 정본 pin(S1 참조 해석기, design 2026-12-15 D-1/D-2).
  // 결정 소비자이므로 derived_latest 는 허용하지 않는다.
  let s1 = "S1 market analysis: none";
  const ref = resolveS1Reference(db, id, { purpose: "industry_market" });
  const version = ref.version_id && ref.payload ? { payload: ref.payload, version_no: ref.version_no } : undefined;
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
              qualitative?: { opportunityFactors?: string[]; riskFactors?: string[] };
            };
          }
        ).matrix ?? {};
      s1 = [
        `S1 baseline: v${version.version_no ?? "?"}`,
        `Reference market size: ${m.anchor?.total ? `$${m.anchor.total.toFixed(2)}B` : "unknown"}`,
        `CAGR: ${cagrPromptValue(m.consistency)}`,
        m.competitive?.structure ? `Competitive structure: ${m.competitive.structure}` : "",
        m.qualitative?.opportunityFactors?.length
          ? `Opportunity factors: ${m.qualitative.opportunityFactors.join(" / ")}`
          : "",
        m.qualitative?.riskFactors?.length ? `Risk factors: ${m.qualitative.riskFactors.join(" / ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    } catch {
      /* malformed payload — keep the "없음" default */
    }
  }

  // S3 근거 — 이 기회에 연결된 최신 완료 시너지 분석 (synergy_version payload).
  let s3 = "S3 synergy and fit assessment: none";
  const synVersion = db
    .query(
      `SELECT v.payload FROM synergy_version v
       JOIN synergy_analysis sa ON sa.id = v.analysis_id
       WHERE sa.opportunity_id = ? AND sa.status = 'completed'
       ORDER BY v.version_no DESC LIMIT 1`,
    )
    .get(id) as { payload: string } | undefined;
  if (synVersion) {
    try {
      const p = JSON.parse(synVersion.payload) as {
        synergyScore?: number;
        synergyRationale?: string;
        shortList?: Array<{ area?: string; verdict?: string; reason?: string }>;
      };
      s3 = [
        `Synergy recommended score: ${typeof p.synergyScore === "number" ? p.synergyScore : "unknown"}`,
        p.synergyRationale ? `Synergy rationale: ${p.synergyRationale}` : "",
        p.shortList?.length
          ? `Priority synergy areas: ${p.shortList.map((s) => `${s.area ?? "?"}(${s.verdict ?? "?"})`).join(", ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
    } catch {
      /* malformed payload — keep the "없음" default */
    }
  }

  const context = [
    `Opportunity: ${opp.name}`,
    `Market: ${opp.market_scope ?? "unset"}${opp.market_size_krw_m ? ` (size ${opp.market_size_krw_m} million KRW)` : ""}${opp.growth_rate !== null && opp.growth_rate !== undefined ? ` · growth ${formatPct(opp.growth_rate)}` : ""}`,
    `Value-chain node: ${opp.value_chain_node ?? "unset"}`,
    `Discovery rationale: ${opp.rationale ?? "none"}`,
    `Attractiveness: ${opp.attractiveness_score ?? "unrated"} · Synergy score (opportunity row): ${opp.synergy_score ?? "unrated"}`,
    ``,
    `[S1 market analysis]\n${s1}`,
    ``,
    `[S3 synergy and fit]\n${s3}`,
    ``,
    `[Deterministic track advisor (ADR-0104) — reference signals]`,
    ...advisory.signals.map((s) => `- ${s.label} (${s.leans}, weight ${s.weight}): ${s.note}`),
    advisory.reReviewTriggers.length > 0 ? `Review triggers: ${advisory.reReviewTriggers.join(" / ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  let draft: RecoDraft;
  let source: "llm" | "synthesis" = "synthesis";
  let provider: string | null = null;
  let note: string;
  if (isLlmConfigured()) {
    const rendered = renderPrompt("s4.route_recommendation", {
      outputLocale,
      params: { context },
    });
    const res = await completeOrFallback(rendered.messages, () => "", {
      maxTokens: 2200,
      agent: rendered.agent,
    });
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
      if (raw) {
        draft = normalizeReco(raw, advisory);
        source = "llm";
        provider = res.provider;
        note = stageText(outputLocale, "s4", "route_recommendation.note.llm");
      } else {
        draft = synthesisReco(
          advisory,
          opp.name,
          stageText(outputLocale, "s4", "route_recommendation.why.parse_failed"),
          outputLocale,
        );
        note = stageText(outputLocale, "s4", "route_recommendation.note.parse_failed");
      }
    } else {
      draft = synthesisReco(
        advisory,
        opp.name,
        stageText(outputLocale, "s4", "route_recommendation.why.llm_failed"),
        outputLocale,
      );
      note = stageText(outputLocale, "s4", "route_recommendation.note.llm_failed");
    }
  } else {
    draft = synthesisReco(
      advisory,
      opp.name,
      stageText(outputLocale, "s4", "route_recommendation.why.unconfigured"),
      outputLocale,
    );
    note = stageText(outputLocale, "s4", "route_recommendation.note.unconfigured");
  }

  appendAudit(db, {
    actor: ctx.userId,
    action: "route_recommendation.generate",
    target: `${id}:${source}`,
    now: new Date().toISOString(),
  });
  return ok({ source, provider, note, recommendation: draft }, 200);
});
