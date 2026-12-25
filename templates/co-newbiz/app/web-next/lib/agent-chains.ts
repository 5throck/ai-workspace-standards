// agent-chains (ADR-0128 step 3) — run compound work as a sequential agent chain.
// Each step reuses an existing lib function and is recorded in the agent run
// ledger. Every output is a proposal; recording and deciding still goes through
// the human gate UI (boundary #2).
//
// ADR-0230 / design 2026-12-16-llm-output-locale §5, §8, §12 row 11:
// - step instruction prose lives in the English prompt registry
//   (`agent_chain.*` entries); this module only passes data and flags.
// - deterministic fallbacks and step labels are rendered per resolved output
//   locale from the `payload.agent_chain.*` catalogs.
import { completeOrFallback, type AgentCallMeta, type LlmMessage } from "./llm.ts";
import { renderPrompt, type PromptKey } from "./prompts.ts";
import { prose, type ProseParams } from "./localization/prose.ts";
import { translateProseValue } from "./localization/server-prose.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";

export interface ChainStepResult {
  step: number;
  agentKey: string;
  purpose: string;
  summary: string;
  source: "llm" | "synthesis";
}

export interface ChainResult {
  chain: string;
  steps: ChainStepResult[];
  answer: string;
}

type Ask = (
  agent: AgentCallMeta,
  system: string,
  user: string,
  fallback: () => string,
  maxTokens?: number,
) => Promise<{ text: string; source: "llm" | "synthesis" }>;

export interface RunOpportunityEvaluationChainOptions {
  /** Resolved output locale of the requesting user (design §4.1, §4.2). */
  outputLocale?: Locale;
}

/** Completed opportunity context (loaded by the caller — the chain is pure). */
export interface OpportunityChainInput {
  opportunityId: string;
  name: string;
  marketScope: string | null;
  rationale: string | null;
  attractivenessScore: number | null;
  factors: { opportunity: string[]; risk: string[] };
}

const CHAIN_PROMPTS = {
  factors: "agent_chain.opportunity_factors",
  attractiveness: "agent_chain.attractiveness_view",
  fit: "agent_chain.fit_view",
  synthesis: "agent_chain.synthesis",
} as const satisfies Record<string, PromptKey>;

function chainText(locale: Locale, code: string, params: ProseParams = {}): string {
  return translateProseValue(prose(code, params), locale);
}

function renderChainPrompt(
  key: PromptKey,
  params: Record<string, string | number | boolean>,
  input: OpportunityChainInput,
  outputLocale: Locale,
): { agent: AgentCallMeta; system: string; user: string } {
  const rendered = renderPrompt(key, { params, outputLocale });
  const system = rendered.messages.find((message) => message.role === "system")?.content ?? "";
  const user = rendered.messages.find((message) => message.role === "user")?.content ?? "";
  return {
    agent: {
      ...rendered.agent,
      contextType: "opportunity",
      contextId: input.opportunityId,
    },
    system,
    user,
  };
}

function contextParams(input: OpportunityChainInput): Record<string, string | boolean> {
  const marketScope = input.marketScope?.trim() ?? "";
  const rationale = input.rationale?.trim() ?? "";
  return {
    opportunityName: input.name,
    hasMarketScope: marketScope !== "",
    noMarketScope: marketScope === "",
    marketScope,
    hasRationale: rationale !== "",
    noRationale: rationale === "",
    rationale,
  };
}

function factorParams(factors: OpportunityChainInput["factors"]): Record<string, string | boolean> {
  return {
    hasOpportunityFactors: factors.opportunity.length > 0,
    noOpportunityFactors: factors.opportunity.length === 0,
    opportunityFactors: factors.opportunity.join(" / "),
    hasRiskFactors: factors.risk.length > 0,
    noRiskFactors: factors.risk.length === 0,
    riskFactors: factors.risk.join(" / "),
  };
}

/** opportunity_evaluation chain: factors → attractiveness → fit → PM synthesis. */
export async function runOpportunityEvaluationChain(
  input: OpportunityChainInput,
  ask: Ask,
  options: RunOpportunityEvaluationChainOptions = {},
): Promise<ChainResult> {
  const outputLocale = options.outputLocale ?? defaultLocale;
  const steps: ChainStepResult[] = [];
  const ctx = contextParams(input);

  // 1) market-intelligence-agent — factor analysis (derive when factors are empty)
  let factors = input.factors;
  if (factors.opportunity.length === 0 && factors.risk.length === 0) {
    const prompt = renderChainPrompt(CHAIN_PROMPTS.factors, ctx, input, outputLocale);
    const insufficient = chainText(outputLocale, "payload.agent_chain.fallback.insufficient_evidence");
    const res = await ask(
      prompt.agent,
      prompt.system,
      prompt.user,
      () => JSON.stringify({ opportunity: [insufficient], risk: [insufficient] }),
      1200,
    );
    try {
      const parsed = JSON.parse(res.text.slice(res.text.indexOf("{"), res.text.lastIndexOf("}") + 1)) as {
        opportunity?: string[];
        risk?: string[];
      };
      if (Array.isArray(parsed.opportunity) && Array.isArray(parsed.risk)) {
        factors = { opportunity: parsed.opportunity.map(String), risk: parsed.risk.map(String) };
      }
    } catch {
      /* factor derivation failed — keep the existing values */
    }
    steps.push({
      step: 1,
      agentKey: "market-intelligence-agent",
      purpose: chainText(outputLocale, "payload.agent_chain.step.purpose_factors"),
      summary: chainText(outputLocale, "payload.agent_chain.step.summary_factors", {
        opportunity: factors.opportunity.length,
        risk: factors.risk.length,
      }),
      source: res.source,
    });
  } else {
    steps.push({
      step: 1,
      agentKey: "market-intelligence-agent",
      purpose: chainText(outputLocale, "payload.agent_chain.step.purpose_factors"),
      summary: chainText(outputLocale, "payload.agent_chain.step.summary_factors_existing", {
        opportunity: factors.opportunity.length,
        risk: factors.risk.length,
      }),
      source: "synthesis",
    });
  }
  const factorsData = factorParams(factors);

  // 2) risk-officer — attractiveness perspective
  const scoreText =
    typeof input.attractivenessScore === "number" && Number.isFinite(input.attractivenessScore)
      ? String(input.attractivenessScore)
      : "";
  const attractionRendered = renderChainPrompt(
    CHAIN_PROMPTS.attractiveness,
    { ...ctx, ...factorsData, hasScore: scoreText !== "", noScore: scoreText === "", attractivenessScore: scoreText },
    input,
    outputLocale,
  );
  const attr = await ask(
    attractionRendered.agent,
    attractionRendered.system,
    attractionRendered.user,
    () =>
      JSON.stringify({
        view: chainText(outputLocale, "payload.agent_chain.fallback.attractiveness_view"),
        caution: chainText(outputLocale, "payload.agent_chain.fallback.attractiveness_caution"),
      }),
    800,
  );
  steps.push({
    step: 2,
    agentKey: "risk-officer",
    purpose: chainText(outputLocale, "payload.agent_chain.step.purpose_attractiveness"),
    summary: extractShort(attr.text, attr.source, outputLocale),
    source: attr.source,
  });

  // 3) process-governance-manager — strategic fit perspective
  const fitPrompt = renderChainPrompt(CHAIN_PROMPTS.fit, { ...ctx, ...factorsData }, input, outputLocale);
  const fit = await ask(
    fitPrompt.agent,
    fitPrompt.system,
    fitPrompt.user,
    () =>
      JSON.stringify({
        view: chainText(outputLocale, "payload.agent_chain.fallback.fit_view"),
        verdict: "Hold",
        reason: chainText(outputLocale, "payload.agent_chain.fallback.fit_reason"),
      }),
    800,
  );
  steps.push({
    step: 3,
    agentKey: "process-governance-manager",
    purpose: chainText(outputLocale, "payload.agent_chain.step.purpose_fit"),
    summary: extractShort(fit.text, fit.source, outputLocale),
    source: fit.source,
  });

  // 4) pm — synthesis (a proposal only, never a decision)
  const synthPrompt = renderChainPrompt(
    CHAIN_PROMPTS.synthesis,
    { ...ctx, ...factorsData, attractivenessView: attr.text, fitView: fit.text },
    input,
    outputLocale,
  );
  const synth = await ask(
    synthPrompt.agent,
    synthPrompt.system,
    synthPrompt.user,
    () =>
      JSON.stringify({
        answer: chainText(outputLocale, "payload.agent_chain.fallback.synthesis_answer"),
        conflicts: chainText(outputLocale, "payload.agent_chain.fallback.synthesis_conflicts"),
      }),
    900,
  );
  steps.push({
    step: 4,
    agentKey: "pm",
    purpose: chainText(outputLocale, "payload.agent_chain.step.purpose_synthesis"),
    summary: chainText(outputLocale, "payload.agent_chain.step.summary_synthesis"),
    source: synth.source,
  });

  let answer = chainText(outputLocale, "payload.agent_chain.fallback.synthesis_parse_failed");
  try {
    const parsed = JSON.parse(synth.text.slice(synth.text.indexOf("{"), synth.text.lastIndexOf("}") + 1)) as {
      answer?: string;
    };
    if (parsed.answer) answer = parsed.answer;
  } catch {
    /* keep the fallback wording */
  }
  return { chain: "opportunity_evaluation", steps, answer };
}

function extractShort(text: string, source: "llm" | "synthesis", outputLocale: Locale): string {
  try {
    const parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { view?: string };
    if (parsed.view) return parsed.view;
  } catch {
    /* return the original text */
  }
  const suffix = source === "llm" ? "" : chainText(outputLocale, "payload.agent_chain.step.fallback_suffix");
  return text.slice(0, 200) + suffix;
}

/** `ask` helper — wraps completeOrFallback with the agent metadata. */
export const chainAsk: Ask = async (agent, system, user, fallback, maxTokens) => {
  const messages: LlmMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const res = await completeOrFallback(messages, fallback, { maxTokens, agent });
  return { text: res.text, source: res.source };
};
