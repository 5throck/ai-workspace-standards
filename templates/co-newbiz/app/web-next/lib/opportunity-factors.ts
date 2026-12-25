// S2 평가 요인 (기회/위험) — 자동 도출(insight-synthesis: LLM + 시장분석 근거)
// 과 수동 등록을 함께 지원한다. 저장은 opportunity.factors_json (0051).
// 매력도 평가가 요인 근거 위에서 이루어지도록 하는 것이 목적이다.
import { getDb } from "../../../db/client.ts";
import { completeOrFallback, isLlmConfigured } from "../lib/llm.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageProse, stageText } from "./stage-prose.ts";
import { replaceLocalizedSourceRows } from "./localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "./localization/enqueue.ts";
import type { ProseValue } from "./localization/prose.ts";
import { resolveS1Reference } from "./s1-reference.ts";

export interface OppFactors {
  opportunity: ProseValue[];
  risk: ProseValue[];
}

function proseOrStringArray(raw: unknown): ProseValue[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (x): x is ProseValue =>
      typeof x === "string" ||
      (typeof x === "object" && x !== null && typeof (x as { code?: unknown }).code === "string"),
  );
}

export function readFactors(row: { factors_json: string | null }): OppFactors {
  if (!row.factors_json) return { opportunity: [], risk: [] };
  try {
    const parsed = JSON.parse(row.factors_json) as Partial<Record<keyof OppFactors, unknown>>;
    return {
      opportunity: proseOrStringArray(parsed.opportunity),
      risk: proseOrStringArray(parsed.risk),
    };
  } catch {
    return { opportunity: [], risk: [] };
  }
}

export function saveFactors(
  db: ReturnType<typeof getDb>,
  id: string,
  factors: OppFactors,
  source: string,
  opts: { outputLocale?: string | null; actor?: string } = {},
): void {
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const actor = opts.actor ?? "opportunity-factors";
  const ts = new Date().toISOString();
  db.transaction(() => {
    db.run("UPDATE opportunity SET factors_json = ?, factors_source = ?, factors_at = ? WHERE id = ?", [
      JSON.stringify(factors),
      source,
      ts,
      id,
    ]);
    replaceLocalizedSourceRows(db, {
      entityType: "opportunity_factors",
      entityId: id,
      payload: factors,
      locale: outputLocale,
      createdBy: actor,
      createdAt: ts,
    });
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "opportunity_factors",
      entityId: id,
      sourceLocale: outputLocale,
      createdBy: actor,
    });
  } catch (err) {
    console.warn(
      `[opportunity-factors] eager localization enqueue failed for ${id}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
}

interface OppRow {
  id: string;
  name: string;
  market_scope: string | null;
  value_chain_node: string | null;
  rationale: string | null;
}

/** 산업 S1 매트릭스 근거를 모아 LLM(없으면 결정론)으로 요인을 도출해 저장한다.
 *  ADR-0132 — 이미 LLM으로 도출된 요인이 있는 상태에서 재도출이 LLM 장애로
 *  합성 폴백에 그치면, 그 결과로 기존 값을 덮어쓰지 않고 실패를 알린다. */
export async function deriveAndSaveFactors(
  db: ReturnType<typeof getDb>,
  opp: OppRow,
  opts: { outputLocale?: string | null; actor?: string } = {},
): Promise<{ factors: OppFactors; source: string; failed?: boolean; error?: string }> {
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const prior = db.query("SELECT factors_json, factors_source FROM opportunity WHERE id = ?").get(opp.id) as
    | { factors_json: string | null; factors_source: string | null }
    | undefined;
  const llmConfiguredAtStart = isLlmConfigured();
  let context = `Opportunity: ${opp.name}\nValue-chain node: ${opp.value_chain_node ?? "unset"}\nRationale: ${opp.rationale ?? "none"}`;
  // Design 2026-12-15 D-2: S2 factors draft reads the opportunity pin first
  // and may label the industry latest as derived_latest only when unpinned.
  const ref = resolveS1Reference(db, opp.id, { purpose: "industry_market", allowDerivedLatest: true });
  const payload = ref.version_id ? ref.payload : undefined;
  if (payload) {
    const m =
      (
        JSON.parse(payload) as {
          matrix?: {
            anchor?: { total?: number };
            chainDirection?: { relatedIndustries?: Array<{ name?: string }> };
            competitive?: { structure?: string };
            qualitative?: { opportunityFactors?: string[]; riskFactors?: string[] };
            externalForecast?: { gapAnalysis?: string; newDrivers?: string[] };
          };
        }
      ).matrix ?? {};
    context += [
      m.anchor?.total ? `\nReference market size (2026 global): $${m.anchor.total.toFixed(2)}B` : "",
      m.chainDirection?.relatedIndustries?.length
        ? `\nAdjacent industries: ${m.chainDirection.relatedIndustries.map((r) => r.name).join(", ")}`
        : "",
      m.competitive?.structure ? `\nCompetitive structure: ${m.competitive.structure}` : "",
      m.qualitative?.opportunityFactors?.length
        ? `\nIndustry opportunity factors: ${m.qualitative.opportunityFactors.join(" / ")}`
        : "",
      m.qualitative?.riskFactors?.length ? `\nIndustry risk factors: ${m.qualitative.riskFactors.join(" / ")}` : "",
      m.externalForecast?.gapAnalysis ? `\nGap analysis: ${m.externalForecast.gapAnalysis}` : "",
      m.externalForecast?.newDrivers?.length
        ? `\nNew or strengthened drivers: ${m.externalForecast.newDrivers.join(" / ")}`
        : "",
    ].join("");
  }

  const rendered = renderPrompt("s2.opportunity_factors", {
    outputLocale,
    params: { context },
  });
  const res = await completeOrFallback(
    rendered.messages,
    () =>
      JSON.stringify({
        opportunity: [stageProse("s2", "factors.fallback.opportunity")],
        risk: [stageProse("s2", "factors.fallback.risk")],
      }),
    { maxTokens: 1200, agent: rendered.agent },
  );

  const text = res.text;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let factors: OppFactors;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Partial<OppFactors>;
    factors = {
      opportunity: (Array.isArray(parsed.opportunity) ? parsed.opportunity : [])
        .filter((x): x is string => typeof x === "string")
        .slice(0, 5),
      risk: (Array.isArray(parsed.risk) ? parsed.risk : [])
        .filter((x): x is string => typeof x === "string")
        .slice(0, 5),
    };
  } catch {
    factors = { opportunity: [], risk: [] };
  }
  if (factors.opportunity.length === 0 && factors.risk.length === 0) {
    factors = {
      opportunity: [stageProse("s2", "factors.fallback.failed")],
      risk: [stageProse("s2", "factors.fallback.failed")],
    };
  }
  const source = res.source === "llm" ? "llm" : "synthesis";
  if (prior?.factors_source === "llm" && prior.factors_json && llmConfiguredAtStart && source !== "llm") {
    return {
      factors: readFactors(prior),
      source: prior.factors_source,
      failed: true,
      error: stageText(outputLocale, "s2", "factors.error.llm_failed"),
    };
  }
  saveFactors(db, opp.id, factors, source, { outputLocale, actor: opts.actor });
  return { factors, source };
}

/** 기회 행 + 현재 저장된 요인을 한 번에 읽는 편의 함수. */
export function loadOpportunityWithFactors(
  id: string,
): { opp: OppRow; factors: OppFactors; source: string | null } | null {
  const row = getDb()
    .query(
      "SELECT id, name, market_scope, value_chain_node, rationale, factors_json, factors_source FROM opportunity WHERE id = ?",
    )
    .get(id) as (OppRow & { factors_json: string | null; factors_source: string | null }) | undefined;
  if (!row) return null;
  return { opp: row, factors: readFactors(row), source: row.factors_source };
}
