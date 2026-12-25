// agent-chains registry migration and deterministic catalog rendering
// (ADR-0230 / design 2026-12-16-llm-output-locale §5, §6.4, §8, §12 row 11).
import { describe, expect, test } from "bun:test";
import { renderPrompt, renderSystemPrompt, promptParams, type PromptKey } from "../../app/web-next/lib/prompts.ts";
import { PM_CATALOG, type PmCatalogEntry } from "../../app/web-next/lib/pm-catalog.generated.ts";
import { promptGroupOf } from "../../app/web-next/lib/flow-prompt-groups.ts";
import { dryRunnablePromptCheck } from "../../app/web-next/lib/dry-run.ts";
import { runOpportunityEvaluationChain, type OpportunityChainInput } from "../../app/web-next/lib/agent-chains.ts";
import { prose } from "../../app/web-next/lib/localization/prose.ts";
import { translateProseValue } from "../../app/web-next/lib/localization/server-prose.ts";
import { hasMarker } from "../../app/web-next/lib/markers.ts";

const CHAIN_KEYS = [
  "agent_chain.opportunity_factors",
  "agent_chain.attractiveness_view",
  "agent_chain.fit_view",
  "agent_chain.synthesis",
] as const;
const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

const INPUT: OpportunityChainInput = {
  opportunityId: "opp-1",
  name: "Acme Robotics",
  marketScope: "Global",
  rationale: "Strong demand.",
  attractivenessScore: 72,
  factors: { opportunity: [], risk: [] },
};

function paramsFor(key: PromptKey, over: Record<string, unknown> = {}): Record<string, string | number | boolean> {
  const declared = promptParams(key).filter((decl) => decl.source !== "locale");
  const out: Record<string, string | number | boolean> = {};
  for (const decl of declared) {
    out[decl.name] = decl.type === "boolean" ? false : decl.type === "number" ? 1 : `sample ${decl.name}`;
  }
  const supplied: Record<string, string | number | boolean> = {
    opportunityName: "Acme Robotics",
    hasMarketScope: true,
    noMarketScope: false,
    marketScope: "Global",
    hasRationale: true,
    noRationale: false,
    rationale: "Strong demand.",
    hasOpportunityFactors: true,
    noOpportunityFactors: false,
    opportunityFactors: "Demand grows",
    hasRiskFactors: true,
    noRiskFactors: false,
    riskFactors: "Competition rises",
    hasScore: true,
    noScore: false,
    attractivenessScore: "72",
    attractivenessView: "Attractive market with watch items.",
    fitView: "Fits our capability with caution.",
    ...over,
  };
  for (const decl of declared) {
    if (Object.hasOwn(supplied, decl.name)) out[decl.name] = supplied[decl.name]!;
  }
  return out;
}

type Ask = Parameters<typeof runOpportunityEvaluationChain>[1];
interface Call {
  agent: Parameters<Ask>[0];
  system: string;
  user: string;
  maxTokens: number | undefined;
}

function recordingAsk(
  reply: (call: { agent: Parameters<Ask>[0]; fallback: () => string; index: number }) => {
    text: string;
    source: "llm" | "synthesis";
  },
) {
  const calls: Call[] = [];
  const ask: Ask = async (agent, system, user, fallback, maxTokens) => {
    const out = reply({ agent, fallback, index: calls.length });
    calls.push({ agent, system, user, maxTokens });
    return out;
  };
  return { ask, calls };
}

describe("agent-chains prompts live in the registry", () => {
  test("every chain prompt is a request-locale prompt visible in the Flow Console platform group", () => {
    for (const key of CHAIN_KEYS) {
      const entry = PM_CATALOG[key as keyof typeof PM_CATALOG] as PmCatalogEntry | undefined;
      expect(entry, key).toBeDefined();
      expect(entry!.activityId).toBeNull();
      expect(entry!.stageId).toBeNull();
      expect(promptGroupOf(entry!)).toBe("platform");
      expect(dryRunnablePromptCheck(key)).toMatchObject({ ok: true, agentKey: entry!.agentKey });
      const rendered = renderPrompt(key, { outputLocale: "en", params: paramsFor(key as PromptKey) });
      expect(rendered.messages).toHaveLength(2);
      expect(rendered.messages[0]!.role).toBe("system");
      expect(rendered.messages[1]!.role).toBe("user");
      expect(rendered.messages[0]!.content).toContain("Write every narrative value in English.");
    }
  });

  test("prompts render in ko and en with English instructions, no role assignment and no Hangul", () => {
    for (const key of CHAIN_KEYS) {
      const ko = renderPrompt(key, { outputLocale: "ko", params: paramsFor(key as PromptKey) });
      const en = renderPrompt(key, { outputLocale: "en", params: paramsFor(key as PromptKey) });
      for (const [locale, rendered] of [
        ["ko", ko],
        ["en", en],
      ] as const) {
        const all = rendered.messages.map((m) => m.content).join("\n");
        expect(all, `${key}/${locale}`).not.toMatch(HANGUL_RE);
        expect(all, `${key}/${locale}`).not.toContain("{{");
        expect(all, `${key}/${locale}`).not.toMatch(/\bYou are\b/i);
        expect(all, `${key}/${locale}`).not.toMatch(/^\s*#\s*Role\b/im);
        expect(rendered.messages[0]!.content).toContain(
          `Write every narrative value in ${locale === "ko" ? "Korean" : "English"}.`,
        );
        expect(rendered.messages[1]!.content).toContain("Acme Robotics");
        expect(rendered.agent.detail?.outputLocale).toBe(locale);
        expect(rendered.agent.key).toBeTruthy();
      }
      expect(ko.templateHash).toBe(en.templateHash);
      expect(renderSystemPrompt(key, "en")).toBe(en.messages[0]!.content);
    }
  });

  test("user templates carry the chain data as English labels", () => {
    const factors = renderPrompt("agent_chain.opportunity_factors", {
      outputLocale: "en",
      params: paramsFor("agent_chain.opportunity_factors"),
    });
    expect(factors.messages[1]!.content).toContain("Opportunity: Acme Robotics (market: Global)");
    expect(factors.messages[1]!.content).toContain("Rationale: Strong demand.");
    const view = renderPrompt("agent_chain.attractiveness_view", {
      outputLocale: "en",
      params: paramsFor("agent_chain.attractiveness_view"),
    });
    expect(view.messages[1]!.content).toContain("Recorded attractiveness score: 72");
    expect(view.messages[1]!.content).toContain("Opportunity factors: Demand grows");
    const synthesis = renderPrompt("agent_chain.synthesis", {
      outputLocale: "en",
      params: paramsFor("agent_chain.synthesis"),
    });
    expect(synthesis.messages[1]!.content).toContain("[Attractiveness view]");
    expect(synthesis.messages[1]!.content).toContain("Attractive market with watch items.");
    expect(synthesis.messages[1]!.content).toContain("[Fit view]");
    expect(synthesis.messages[1]!.content).toContain("Fits our capability with caution.");
  });
});

describe("deterministic agent-chain catalogs", () => {
  test("fallback keys render in ko and en with localized marker labels (never raw tokens)", () => {
    const ko = translateProseValue(prose("payload.agent_chain.fallback.insufficient_evidence"), "ko");
    expect(ko).toBe("근거 부족 — 분석가 확인 필요");
    expect(ko).not.toContain("[[insufficient_evidence]]");
    const en = translateProseValue(prose("payload.agent_chain.fallback.insufficient_evidence"), "en");
    expect(en).toBe("Insufficient evidence — analyst confirmation required");
    expect(en).not.toContain("[[insufficient_evidence]]");
    expect(hasMarker(en, "insufficient_evidence")).toBe(true);
    expect(
      translateProseValue(prose("payload.agent_chain.step.summary_factors", { opportunity: 2, risk: 1 }), "en"),
    ).toBe("2 opportunities · 1 risk");
    expect(
      translateProseValue(prose("payload.agent_chain.step.summary_factors", { opportunity: 2, risk: 1 }), "ko"),
    ).toBe("기회 2건 · 위험 1건");
  });
});

describe("runOpportunityEvaluationChain", () => {
  test("renders the registry prompts for the resolved locale and records detail.outputLocale", async () => {
    const views = new Map<string, string>();
    const { ask, calls } = recordingAsk(({ agent }) => {
      const text =
        agent.key === "market-intelligence-agent"
          ? JSON.stringify({ opportunity: ["Robotics demand grows"], risk: ["Incumbents lower prices"] })
          : agent.key === "risk-officer"
            ? JSON.stringify({ view: "Attractive but competitive.", caution: "Watch pricing." })
            : agent.key === "process-governance-manager"
              ? JSON.stringify({ view: "Fits capability with caution.", verdict: "Hold", reason: "Capability gap." })
              : JSON.stringify({ answer: "Proceed with a Hold proposal.", conflicts: "none" });
      views.set(agent.key, text);
      return { text, source: "llm" };
    });

    const result = await runOpportunityEvaluationChain(INPUT, ask, { outputLocale: "en" });
    expect(calls.map((c) => c.agent.key)).toEqual([
      "market-intelligence-agent",
      "risk-officer",
      "process-governance-manager",
      "pm",
    ]);
    for (const [index, call] of calls.entries()) {
      const key = CHAIN_KEYS[index]!;
      expect(call.agent.detail?.outputLocale).toBe("en");
      expect(call.agent.contextType).toBe("opportunity");
      expect(call.agent.contextId).toBe("opp-1");
      expect(call.system).toBe(renderSystemPrompt(key, "en"));
      expect(call.system).toContain("Write every narrative value in English.");
      expect(call.user).not.toContain("{{");
    }
    expect(calls[0]!.user).toContain("Opportunity: Acme Robotics (market: Global)");
    expect(calls[1]!.user).toContain("Recorded attractiveness score: 72");
    expect(calls[1]!.user).toContain("Opportunity factors: Robotics demand grows");
    expect(calls[3]!.user).toContain(views.get("risk-officer")!);
    expect(calls[3]!.user).toContain(views.get("process-governance-manager")!);
    expect(result.steps.map((s) => s.purpose)).toEqual([
      "Opportunity and risk factors",
      "Attractiveness view",
      "Fit view",
      "Synthesis",
    ]);
    expect(result.steps[0]!.summary).toBe("1 opportunity · 1 risk");
    expect(result.steps[1]!.summary).toBe("Attractive but competitive.");
    expect(result.steps[2]!.summary).toBe("Fits capability with caution.");
    expect(result.steps[3]!.summary).toBe("Agent perspective synthesis");
    expect(result.answer).toBe("Proceed with a Hold proposal.");
  });

  test("fallbacks and step labels render from the catalogs in en and ko", async () => {
    for (const locale of ["ko", "en"] as const) {
      const { ask, calls } = recordingAsk(({ fallback }) => ({ text: fallback(), source: "synthesis" }));
      const result = await runOpportunityEvaluationChain(INPUT, ask, { outputLocale: locale });
      expect(calls).toHaveLength(4);
      if (locale === "en") {
        expect(calls[0]!.system).toContain("Write every narrative value in English.");
        expect(calls[1]!.user).toContain("Opportunity factors: Insufficient evidence — analyst confirmation required");
        expect(calls[1]!.user).not.toContain("[[insufficient_evidence]]");
        expect(calls[1]!.user).toContain("Recorded attractiveness score: 72");
        expect(result.steps.map((s) => s.purpose)).toEqual([
          "Opportunity and risk factors",
          "Attractiveness view",
          "Fit view",
          "Synthesis",
        ]);
        expect(result.steps[0]!.summary).toBe("1 opportunity · 1 risk");
        expect(result.steps[1]!.summary).toBe(
          "Deterministic fallback — attractiveness view not generated. Analyst confirmation required.",
        );
        expect(result.steps[2]!.summary).toBe("Deterministic fallback — fit analysis not generated.");
        expect(result.steps[3]!.summary).toBe("Agent perspective synthesis");
        expect(result.answer).toBe(
          "Deterministic fallback — review each perspective and have an analyst synthesize them.",
        );
        expect(JSON.stringify(result)).not.toMatch(HANGUL_RE);
      } else {
        expect(calls[0]!.system).toContain("Write every narrative value in Korean.");
        expect(calls[1]!.user).toContain("Opportunity factors: 근거 부족 — 분석가 확인 필요");
        expect(calls[1]!.user).not.toContain("[[insufficient_evidence]]");
        expect(result.steps.map((s) => s.purpose)).toEqual(["기회/위험 요인", "매력도 관점", "적합성 관점", "종합"]);
        expect(result.steps[0]!.summary).toBe("기회 1건 · 위험 1건");
        expect(result.steps[1]!.summary).toBe("결정론 폴백 — 매력도 관점 분석 미생성. 분석가 확인 필요.");
        expect(result.answer).toBe("결정론 폴백 — 각 관점 분석을 확인한 뒤 분석가가 종합하세요.");
      }
      for (const call of calls) expect(call.agent.detail?.outputLocale).toBe(locale);
    }
  });

  test("existing factors skip step 1 and render missing context/score labels", async () => {
    const input: OpportunityChainInput = {
      ...INPUT,
      marketScope: null,
      rationale: null,
      attractivenessScore: null,
      factors: { opportunity: ["Demand grows", "Margin improves"], risk: ["Supply risk"] },
    };
    const { ask, calls } = recordingAsk(({ agent, fallback }) => {
      if (agent.key === "market-intelligence-agent") throw new Error("step 1 must not call the LLM");
      return { text: fallback(), source: "synthesis" };
    });
    const result = await runOpportunityEvaluationChain(input, ask, { outputLocale: "en" });
    expect(calls.map((c) => c.agent.key)).toEqual(["risk-officer", "process-governance-manager", "pm"]);
    expect(result.steps[0]!.source).toBe("synthesis");
    expect(result.steps[0]!.summary).toBe("Using recorded factors — 2 opportunities · 1 risk");
    expect(calls[0]!.user).toContain("(market: not set)");
    expect(calls[0]!.user).toContain("Rationale: none provided");
    expect(calls[0]!.user).toContain("Recorded attractiveness score: not evaluated");
    expect(calls[0]!.user).toContain("Opportunity factors: Demand grows / Margin improves");
  });

  test("unparseable synthesis fallback prose keeps the localized fallback suffix", async () => {
    const { ask } = recordingAsk(() => ({
      text: "plain non-json view",
      source: "synthesis",
    }));
    const result = await runOpportunityEvaluationChain(
      { ...INPUT, factors: { opportunity: ["Demand grows"], risk: ["Supply risk"] } },
      ask,
      { outputLocale: "en" },
    );
    expect(result.steps[1]!.summary).toBe("plain non-json view (fallback)");
    expect(result.steps[2]!.summary).toBe("plain non-json view (fallback)");
    expect(result.answer).toBe("Chain synthesis failed — check each step result.");
  });
});
