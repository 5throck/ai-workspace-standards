// committee-agents — the pluggable member-executor seam for committee
// deliberation (ADR-0097 §5, owner decision 10 / ADR-0196 amendment
// 2026-11-09). Committee meetings run only when the LLM is actually
// available:
//
//   - LLM (the only real-meeting path): registered at server bootstrap via
//     setCallAgentFactory() when an LLM provider is configured. This module
//     deliberately contains no LLM client and no API key handling.
//   - Deterministic (the role-templated position emitter): NO longer a
//     silent fallback. It is reachable only through explicit injection —
//     the opts.callAgent seam (tests, dry-run tooling) or the CLI
//     --deterministic flag.
//
// When no factory is registered, getCommitteeCallAgent() throws the
// llm_required guidance instead of silently emitting template positions.
//
// One engine, two consumers: the steering-committee session and the /meeting
// ad-hoc mode both call getCommitteeCallAgent() (ADR-0097 §7).

import type { AgentCallResult, CallAgent } from "./agent-orchestrator.ts";
import { isCommitteeResponsive } from "./committee-flags.ts";
import { committeeText } from "./committee-text.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";

interface RoleTemplate {
  key: string;
  recommendation: "go" | "hold" | "kill";
  confidence: number;
  vetoDissent?: boolean;
  /** ADR-0104 5criteria x 1-3 per-seat scorecard input. */
  criteriaScores: Record<string, number>;
}
const NEUTRAL_SCORES: Record<string, number> = {
  control_need: 2,
  capability_criticality: 2,
  market_uncertainty: 2,
  integration_capacity: 2,
  speed_to_capability: 2,
};

/** Role templates keyed by agent_key; the wording lives in
 * payload.committee.agents.* / payload.committee.agent_stances.* (ko/en). */
const ROLE_TEMPLATES: Record<string, RoleTemplate> = {
  "brownfield-agent": { key: "brownfield_agent", recommendation: "go", confidence: 75, criteriaScores: NEUTRAL_SCORES },
  "greenfield-agent": { key: "greenfield_agent", recommendation: "go", confidence: 75, criteriaScores: NEUTRAL_SCORES },
  "industry-lead": { key: "industry_lead", recommendation: "go", confidence: 72, criteriaScores: NEUTRAL_SCORES },
  "region-lead": { key: "region_lead", recommendation: "go", confidence: 68, criteriaScores: NEUTRAL_SCORES },
  "market-intelligence-agent": {
    key: "market_intelligence_agent",
    recommendation: "go",
    confidence: 70,
    criteriaScores: NEUTRAL_SCORES,
  },
  "valuation-agent": { key: "valuation_agent", recommendation: "go", confidence: 65, criteriaScores: NEUTRAL_SCORES },
  "group-review-agent": {
    key: "group_review_agent",
    recommendation: "go",
    confidence: 68,
    criteriaScores: NEUTRAL_SCORES,
  },
  "financing-agent": { key: "financing_agent", recommendation: "go", confidence: 68, criteriaScores: NEUTRAL_SCORES },
  "site-facility-agent": {
    key: "site_facility_agent",
    recommendation: "go",
    confidence: 66,
    criteriaScores: NEUTRAL_SCORES,
  },
  "legal-counsel": { key: "legal_counsel", recommendation: "go", confidence: 70, criteriaScores: NEUTRAL_SCORES },
  "hr-integration-agent": {
    key: "hr_integration_agent",
    recommendation: "go",
    confidence: 67,
    criteriaScores: NEUTRAL_SCORES,
  },
  "ir-agent": { key: "ir_agent", recommendation: "go", confidence: 64, criteriaScores: NEUTRAL_SCORES },
  "ip-agent": { key: "ip_agent", recommendation: "go", confidence: 65, criteriaScores: NEUTRAL_SCORES },
  "risk-officer": {
    key: "risk_officer",
    recommendation: "kill",
    confidence: 80,
    vetoDissent: true,
    criteriaScores: {
      control_need: 3,
      capability_criticality: 3,
      market_uncertainty: 3,
      integration_capacity: 1,
      speed_to_capability: 1,
    },
  },
  default: { key: "default", recommendation: "hold", confidence: 60, criteriaScores: NEUTRAL_SCORES },
};

/**
 * ADR-0196 responsive-rounds tail fields. A template seat has a fixed stance,
 * so it answers nobody by name and never changes its mind: an empty
 * responds_to and stance_changed=false keep the tail shape identical to an LLM
 * seat's, so no-LLM deployments and boundary tests see the same contract.
 */
const RESPONSIVE_TAIL = { responds_to: [], stance_changed: false, issues: [] } as const;

/** The review topic line of the user prompt, without depending on prompt prose. */
function topicFromPrompt(prompt: string): string {
  const lines = prompt.split("\n");
  const at = lines.findIndex((l) => l.trim() === "## Review topic");
  if (at >= 0) {
    const next = lines.slice(at + 1).find((l) => l.trim().length > 0);
    if (next) return next.trim();
  }
  return lines.find((l) => l.trim().length > 0 && !l.startsWith("You are")) ?? prompt;
}

function positionFor(agentKey: string, prompt: string, outputLocale: Locale = defaultLocale): AgentCallResult {
  const responsive = isCommitteeResponsive();
  const t = ROLE_TEMPLATES[agentKey] ?? ROLE_TEMPLATES.default;
  const topic = topicFromPrompt(prompt);
  const md = [
    `### [${committeeText(outputLocale, `agents.${t.key}`)}] ${agentKey}`,
    "",
    committeeText(outputLocale, `agent_stances.${t.key}`),
    "",
    committeeText(outputLocale, "position.topic_line", { topic }),
    "",
    committeeText(outputLocale, t.vetoDissent ? "position.judgement_red" : "position.judgement_default"),
    "",
    `<!--position-meta:${JSON.stringify({ recommendation: t.recommendation, veto_dissent: t.vetoDissent === true, confidence: t.confidence, seat: agentKey, criteria_scores: t.criteriaScores, ...(responsive ? RESPONSIVE_TAIL : {}) })}-->`,
  ].join("\n");
  return {
    positionMd: md,
    confidence: t.confidence,
    recommendation: t.recommendation,
    vetoDissent: t.vetoDissent,
    criteriaScores: t.criteriaScores,
    ...(responsive ? { respondsTo: [], stanceChanged: false, issues: [] } : {}),
  };
}

type CallAgentFactory = () => CallAgent;

/**
 * The seam store lives on globalThis, not in module state: Next.js compiles
 * the instrumentation bootstrap and each route handler as separate bundles
 * (and dev HMR recompiles per edit), so a module-level variable registered at
 * boot is invisible to the route's own module instance. Without this,
 * route-side getCommitteeCallAgent() sees no factory even after a successful
 * bootstrap registration (the post-845 dev "llm_required" incident).
 */
const CALL_AGENT_FACTORY_KEY = "__coNewbizCommitteeCallAgentFactory";

function getCallAgentFactory(): CallAgentFactory | null {
  return ((globalThis as Record<string, unknown>)[CALL_AGENT_FACTORY_KEY] as CallAgentFactory | undefined) ?? null;
}

/**
 * The seam: the LLM-backed implementation registers a factory here at server
 * bootstrap (instrumentation.ts, when the provider is configured). Nothing
 * else in this module needs to change — the session engine and /meeting are
 * agnostic to which strategy is active.
 */
export function setCallAgentFactory(next: CallAgentFactory | null): void {
  (globalThis as Record<string, unknown>)[CALL_AGENT_FACTORY_KEY] = next;
}

/**
 * Whether the seats (and the ADR-0196 chair passes) reach the LLM: the
 * bootstrap seam registered a factory. Tests never register the real
 * factory, so chair passes stay deterministic there.
 */
export function committeeSeatsUseLlm(): boolean {
  return getCallAgentFactory() !== null;
}

/**
 * Owner decision 10 (2026-11-09, ADR-0196 amendment): committee meetings run
 * only when the LLM is actually available. Without a configured provider,
 * convening must STOP with this guidance instead of silently running
 * template positions.
 */
export const COMMITTEE_LLM_GUIDANCE =
  "Committee deliberation needs a configured LLM provider. Configure it, or convene a hybrid/human_only session for human-led review, or pass an explicit callAgent for an injected deterministic run.";

/** Thrown by getCommitteeCallAgent when no provider is configured. */
export class CommitteeLlmRequiredError extends Error {
  readonly code = "llm_required";
  constructor() {
    super(COMMITTEE_LLM_GUIDANCE);
  }
}

/** Whether an LLM-backed callAgent can actually be constructed right now. */
export function committeeLlmAvailable(): boolean {
  return getCallAgentFactory() !== null;
}

/**
 * The local, dependency-free role-templated implementation (industry /
 * region / quant / red team / domain expert). No external LLM, fully
 * reproducible. NOT a silent fallback — reachable only via explicit
 * injection (tests, dry-run tooling, the CLI --deterministic flag).
 */
export function deterministicCallAgent(): CallAgent {
  return (agentKey, prompt, opts) =>
    Promise.resolve(positionFor(agentKey, prompt, opts?.outputLocale ?? defaultLocale));
}

export function getCommitteeCallAgent(): CallAgent {
  const f = getCallAgentFactory();
  if (f !== null) return f();
  throw new CommitteeLlmRequiredError();
}
