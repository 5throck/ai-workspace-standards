// llm-executors — the LLM-backed implementations for the two documented
// executor seams (registered at server bootstrap, instrumentation.ts):
//
//   makeLlmBusinessCaseExecutor() — CO_NEWBIZ_BUSINESS_CASE_AGENTS=llm.
//     Persistence stays DETERMINISTIC: the default executor runs first (it
//     owns business_case_model/line + valuation_simulation rows and the
//     seeded, reproducible numbers — boundary: quantitative results are
//     computed, never generated). The LLM then enriches ONLY the returned
//     markdown prose around those computed facts; on any LLM failure the
//     deterministic text passes through unchanged.
//
//   makeLlmDdTailorExecutor() — CO_NEWBIZ_DD_TAILOR_AGENTS=llm.
//     The model proposes industry-tailored checklist items for a domain.
//     Honesty constraint (ADR-0099 §6, binding): the model is told never to
//     invent sources, so source_url stays null and source_reliability 'C' —
//     visibly unsourced, approvable only on its own merits. A future
//     WebSearch-backed upgrade is the path to real provenance, not prompt
//     engineering here.
import { complete, isLlmConfigured } from "./llm.ts";
import {
  defaultExecutor as bcDefaultExecutor,
  type BusinessCaseStep,
  type BusinessCaseStepExecutor,
} from "./business-case-generator.ts";
import type { DdTailorExecutor, TailorItemDraft } from "./dd-checklist-tailor.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";

function llmUnavailable(): Error {
  return new Error("LLM provider is not configured (CO_NEWBIZ_LLM_PROVIDER/API_KEY/MODEL).");
}

// ── Business case prose enrichment ──────────────────────────────────────────

const BC_AGENT_KEY: Record<BusinessCaseStep, string> = {
  growth_projection: "financial-analyst",
  valuation_model: "valuation-agent",
  distributional_valuation: "quant-methodologist",
  scenario_risk_assessment: "quant-methodologist",
};

const BC_STEP_ROLE: Record<BusinessCaseStep, string> = {
  growth_projection: "financial analyst (financial-analyst)",
  valuation_model: "valuation specialist (valuation-agent)",
  distributional_valuation: "quantitative methodology specialist (quant-methodologist)",
  scenario_risk_assessment: "quantitative methodology specialist (quant-methodologist)",
};

export function makeLlmBusinessCaseExecutor(outputLocale: Locale = defaultLocale): BusinessCaseStepExecutor {
  const base = bcDefaultExecutor();
  return async (step, ctx) => {
    const deterministic = await base(step, ctx); // persistence + computed numbers
    if (!isLlmConfigured()) throw llmUnavailable();
    try {
      const rendered = renderPrompt("s8.business_case_prose", {
        outputLocale,
        agentKey: BC_AGENT_KEY[step],
        params: {
          stepRole: BC_STEP_ROLE[step],
          scenario: ctx.scenario,
          deterministicBlock: deterministic,
        },
      });
      const prose = await complete(rendered.messages, {
        temperature: 0.4,
        maxTokens: 800,
        agent: rendered.agent,
      });
      return prose.trim() || deterministic;
    } catch {
      // LLM 실패 시에도 사업성 분석은 결정론적 산출물로 완결된다 — 체인이 죽지 않는다.
      return deterministic;
    }
  };
}

// ── DD checklist tailoring ──────────────────────────────────────────────────

export function parseDrafts(raw: string): TailorItemDraft[] {
  const jsonText = raw.replace(/```(?:json)?/g, "").trim();
  const start = jsonText.indexOf("[");
  const end = jsonText.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const drafts: TailorItemDraft[] = [];
  for (const item of parsed) {
    const label =
      typeof (item as { item_label?: unknown }).item_label === "string"
        ? (item as { item_label: string }).item_label.trim()
        : "";
    if (!label) continue; // never persist an empty proposal
    const rationale =
      typeof (item as { rationale?: unknown }).rationale === "string"
        ? (item as { rationale: string }).rationale.trim()
        : "";
    drafts.push({
      itemLabel: label.slice(0, 500),
      rationale: rationale.slice(0, 2000),
      // ADR-0099 §6: the LLM is never trusted to cite — sources stay empty.
      sourceUrl: null,
      sourceReliability: "C",
    });
  }
  return drafts.slice(0, 10);
}

export function makeLlmDdTailorExecutor(outputLocale: Locale = defaultLocale): DdTailorExecutor {
  return async (domain, ctx) => {
    if (!isLlmConfigured()) throw llmUnavailable();
    const locale = ctx.outputLocale ?? outputLocale;
    const rendered = renderPrompt("s9.dd_tailor.draft", {
      outputLocale: locale,
      params: { domain, industry: ctx.industry, projectId: ctx.projectId },
    });
    const raw = await complete(rendered.messages, {
      temperature: 0.4,
      maxTokens: 1400,
      agent: rendered.agent,
    });
    let drafts = parseDrafts(raw);
    if (drafts.length === 0) throw new Error("LLM tailor reply could not be parsed as an item array.");
    // Output-language rule (ADR-0230 / design §6.1-§6.3): the item label is the
    // visible one-liner, so the label alone decides. A valid industry name in the
    // other script inside a sentence must NOT pass, and the rationale does not
    // rescue a wrong-language label. TWO repair retries; a reply that still
    // ignores the required output language fails the tailor loudly so the person
    // can retry instead of shipping wrong-language items.
    const labelScript: Record<string, "hangul" | "latin"> = { ko: "hangul" };
    const labelMatchesLocale = (d: { itemLabel: string }): boolean => {
      const hangul = (d.itemLabel.match(/[가-힣]/g) ?? []).length;
      const latin = (d.itemLabel.match(/[A-Za-z]/g) ?? []).length;
      if ((labelScript[locale] ?? "latin") === "hangul") return hangul >= latin;
      return latin > 0 && hangul < latin;
    };
    const repairOnce = async (rejectedText: string, attempt: number) => {
      const repairRendered = renderPrompt("s9.dd_tailor.repair", {
        outputLocale: locale,
        params: { attempt, rejectedText: rejectedText.slice(0, 1500) },
      });
      const repair = await complete(repairRendered.messages, {
        temperature: 0.2 + attempt * 0.1,
        maxTokens: 1400,
        agent: repairRendered.agent,
      });
      return parseDrafts(repair);
    };
    if (!drafts.every(labelMatchesLocale)) {
      let rejectedText = raw;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const repaired = await repairOnce(rejectedText, attempt);
        if (repaired.length === 0) throw new Error("LLM tailor retry reply could not be parsed as an item array.");
        if (repaired.every(labelMatchesLocale)) {
          drafts = repaired;
          break;
        }
        rejectedText = JSON.stringify(repaired.map((d) => ({ item_label: d.itemLabel, rationale: d.rationale })));
        if (attempt === 2 && !repaired.every(labelMatchesLocale)) {
          throw new Error(
            "LLM tailor reply was not written in the required output language after two retries — run generation again.",
          );
        }
      }
    }
    return drafts;
  };
}
