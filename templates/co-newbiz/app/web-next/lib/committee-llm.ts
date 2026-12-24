// committee-llm — the LLM-mode CallAgent implementation for committee
// deliberation (ADR-0097 §5, the seam documented in lib/committee-agents.ts).
// Registered at server bootstrap (instrumentation.ts) when the multi-provider
// LLM client (lib/llm.ts, ADR-0074) is configured; without it, deliberation
// refuses with llm_required (ADR-0196 decision 10 — no mode env var). The
// boundary-#2 regression tests and any
// LLM-less deployment must keep working unchanged.
//
// Contract in/out (agent-orchestrator.ts): (agentKey, prompt) →
// { positionMd, confidence?, recommendation?, vetoDissent? }. The model is
// asked to end its markdown position with the same machine-readable tail the
// deterministic templates emit — <!--position-meta:{...}--> — which
// runDeliberationRounds/buildSynthesis parse. On any LLM or parse failure we
// degrade honestly: the raw text becomes the position and the judgment fields
// are left unset (an unparseable position is treated as a plain contribution,
// never a fabricated verdict).
import { complete } from "./llm.ts";
import type { AgentCallResult, PositionAct, PositionResponse, Recommendation } from "./agent-orchestrator.ts";
import { renderPrompt, type PromptKey, type RenderPromptResult, type TemplateKey } from "./prompts.ts";
import type { CallTurn } from "./committee-turns.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";
import { committeeText } from "./committee-text.ts";

export type CommitteePromptParams = Record<string, string | number | boolean>;

/** Render one committee registry prompt with outputLocale and complete it.
 * Every committee LLM call goes through renderPrompt so detail.outputLocale
 * (and detail.template for user_template variants) lands in the run ledger. */
function committeeComplete(
  key: PromptKey | TemplateKey,
  outputLocale: Locale,
  agentKey: string,
  params: CommitteePromptParams,
  opts: { temperature: number; maxTokens: number; signal?: AbortSignal },
): Promise<string> {
  const rendered = renderPrompt(key, { outputLocale, agentKey, params });
  return complete(rendered.messages, {
    temperature: opts.temperature,
    maxTokens: opts.maxTokens,
    agent: rendered.agent,
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
}

// Lazy up to the closing comment (not the first `}`): the tail carries nested
// JSON (criteria_scores, responds_to) — a `[^}]*` body never matched those.
const META_RE = /<!--position-meta:\s*(\{[\s\S]*?\})\s*-->/;

const CRITERIA_KEYS = [
  "control_need",
  "capability_criticality",
  "market_uncertainty",
  "integration_capacity",
  "speed_to_capability",
];
const POSITION_ACTS: readonly PositionAct[] = ["agree", "rebut", "ask"];
const SEAT_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ISSUE_ID_RE = /^I\d{1,2}$/;
const MAX_RESPONSES = 8;
const MAX_ISSUES = 8;

/**
 * Whitelist-normalize `responds_to` (ADR-0196 §2.1; LLM JSON is never trusted
 * raw). An entry survives only with a seat-key-shaped `seat` and an `act` in
 * agree|rebut|ask; `issue` is kept only when it looks like an agenda id.
 * When `knownSeats` is given (the session's seats), entries naming any other
 * seat are dropped too — a fabricated colleague never reaches the record.
 */
function normalizeRespondsTo(value: unknown, knownSeats?: readonly string[]): PositionResponse[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const clean: PositionResponse[] = [];
  for (const item of value) {
    if (clean.length >= MAX_RESPONSES) break;
    if (!item || typeof item !== "object") continue;
    const { seat, act, issue } = item as Record<string, unknown>;
    if (typeof seat !== "string" || !SEAT_KEY_RE.test(seat)) continue;
    if (knownSeats && !knownSeats.includes(seat)) continue;
    if (typeof act !== "string" || !(POSITION_ACTS as readonly string[]).includes(act)) continue;
    const entry: PositionResponse = { seat, act: act as PositionAct };
    if (typeof issue === "string" && ISSUE_ID_RE.test(issue)) entry.issue = issue;
    clean.push(entry);
  }
  return clean;
}

function normalizeIssues(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const clean: string[] = [];
  for (const v of value) {
    if (clean.length >= MAX_ISSUES) break;
    if (typeof v === "string" && ISSUE_ID_RE.test(v) && !clean.includes(v)) clean.push(v);
  }
  return clean;
}

/**
 * Parse the position-meta tail. Exported for unit tests. The ADR-0196 fields
 * (responds_to, stance_changed, issues) are optional and allowlisted; old tails
 * without them parse exactly as before.
 */
export function parsePositionMeta(text: string, opts: { knownSeats?: readonly string[] } = {}): AgentCallResult | null {
  const m = text.match(META_RE);
  if (!m) return null;
  try {
    const raw = JSON.parse(m[1]) as {
      recommendation?: string;
      confidence?: number;
      veto_dissent?: boolean;
      criteria_scores?: Record<string, unknown>;
      responds_to?: unknown;
      stance_changed?: unknown;
      issues?: unknown;
    };
    const rec = raw.recommendation as Recommendation | undefined;
    if (rec !== undefined && rec !== "go" && rec !== "hold" && rec !== "kill") return null;
    const confidence =
      typeof raw.confidence === "number" ? Math.max(0, Math.min(100, Math.round(raw.confidence))) : undefined;
    // criteria_scores — whitelist-normalize (LLM JSON is never trusted raw):
    // only the 5 known keys, only integers 1-3, anything else dropped.
    let criteriaScores: Record<string, number> | undefined;
    if (raw.criteria_scores && typeof raw.criteria_scores === "object") {
      const clean: Record<string, number> = {};
      for (const k of CRITERIA_KEYS) {
        const v = Number((raw.criteria_scores as Record<string, unknown>)[k]);
        if (Number.isInteger(v) && v >= 1 && v <= 3) clean[k] = v;
      }
      if (Object.keys(clean).length > 0) criteriaScores = clean;
    }
    const result: AgentCallResult = {
      positionMd: text.replace(META_RE, "").trim(),
      confidence,
      recommendation: rec,
      vetoDissent: raw.veto_dissent === true ? true : undefined,
      criteriaScores,
    };
    // ADR-0196 fields are added only when present, so a legacy tail yields the
    // exact legacy result shape.
    const respondsTo = normalizeRespondsTo(raw.responds_to, opts.knownSeats);
    if (respondsTo !== undefined) result.respondsTo = respondsTo;
    if (typeof raw.stance_changed === "boolean") result.stanceChanged = raw.stance_changed;
    const issues = normalizeIssues(raw.issues);
    if (issues !== undefined) result.issues = issues;
    return result;
  } catch {
    return null;
  }
}

/**
 * Chair agenda pass caller (ADR-0196 §2.2): committee.agenda system prompt,
 * temperature 0.2, ~600 output tokens. Returns the RAW model text — parsing,
 * the 2–5 issue clamp, and the deterministic fallback live in
 * committee-chair.ts so the fallback rule is testable without an LLM.
 * Throws on any LLM error (including budget/rate limit) — the caller falls
 * back; the run never fails because of a chair pass.
 */
export function makeLlmChairAgenda(
  outputLocale: Locale = defaultLocale,
): (params: CommitteePromptParams) => Promise<string> {
  return async (params) =>
    committeeComplete("committee.agenda.prompt", outputLocale, "process-governance-manager", params, {
      temperature: 0.2,
      // 600 fit 2-5 bare issue titles; the turn engine's opening agenda also carries 3-5 participants
      // with a one-line reason per issue (ADR-0204), which needs room or the JSON is cut mid-object.
      maxTokens: 2000,
    });
}

/**
 * Timeout budget for the chair minutes LLM pass. The single call generates up
 * to 6000 output tokens of structured Korean JSON, which at realistic
 * throughput can exceed the LLM client's default timeout whenever the output
 * is large (5 of the last 9 real sessions fell back this way). The pass runs
 * on the async background convene path — the POST route already returned 202 —
 * so a longer budget costs no request latency, and the deterministic fallback
 * it used to degrade into is exactly the all-"unresolved" empty skeleton this
 * budget exists to eliminate.
 */
export const CHAIR_MINUTES_TIMEOUT_MS = 300_000;

/**
 * Chair minutes pass caller (ADR-0196 §2.3): committee.minutes system
 * prompt, temperature 0.2, 6000 output tokens. Same raw-text contract as
 * makeLlmChairAgenda.
 */
export function makeLlmChairMinutes(
  outputLocale: Locale = defaultLocale,
): (params: CommitteePromptParams) => Promise<string> {
  return async (params) =>
    committeeComplete("committee.minutes.prompt", outputLocale, "process-governance-manager", params, {
      temperature: 0.2,
      // A full-roster session (12 seats x 2 rounds) needs room for every
      // exchange; 2500 truncated mid-JSON, the parse returned null, and the
      // minutes silently degraded to the empty skeleton.
      maxTokens: 6000,
      // The default transport timeout is sized for small completions and cut
      // off large minutes drafts mid-JSON; CHAIR_MINUTES_TIMEOUT_MS gives the
      // pass its own budget (see the constant's rationale above).
      signal: AbortSignal.timeout(CHAIR_MINUTES_TIMEOUT_MS),
    });
}

/**
 * Chair minutes pass caller for a turn-engine meeting (ADR-0204 phase 3): the
 * committee.minutes_turns system prompt. The model only selects excerpt turns
 * (and verbatim fragments) and lists open items, so the output is small; the
 * same raw-text contract and timeout budget as makeLlmChairMinutes.
 */
export function makeLlmChairMinutesV2(
  outputLocale: Locale = defaultLocale,
): (params: CommitteePromptParams) => Promise<string> {
  return async (params) =>
    committeeComplete("committee.minutes_turns.prompt", outputLocale, "process-governance-manager", params, {
      temperature: 0.2,
      maxTokens: 3000,
      signal: AbortSignal.timeout(CHAIR_MINUTES_TIMEOUT_MS),
    });
}

export function makeLlmCommitteeAgent(
  defaultOutputLocale: Locale = defaultLocale,
): (agentKey: string, prompt: string, opts?: { outputLocale?: Locale }) => Promise<AgentCallResult> {
  return async (agentKey, prompt, opts) => {
    const outputLocale = opts?.outputLocale ?? defaultOutputLocale;
    const rendered = renderPrompt("committee.position", { outputLocale, agentKey });
    const messages = [...rendered.messages, { role: "user" as const, content: prompt }];
    try {
      const text = await complete(messages, {
        temperature: 0.4,
        maxTokens: 900,
        agent: rendered.agent,
      });
      const parsed = parsePositionMeta(text);
      if (parsed) {
        // Design §9.1 (F1, amendment 2026-11-11): re-serialize a CANONICAL
        // tail from the PARSED (whitelisted) fields and append it, so the
        // returned positionMd — what runDeliberationRounds and the hybrid
        // advance path store into agent_position.position_md — carries the
        // same machine-readable tail the deterministic emitter
        // (committee-agents.ts) and the human route (committee-session.ts)
        // append inline. Design §2.5 (S2 storage) keeps the structured
        // fields inside the position text; every consumer re-parses the
        // STORED text, so a stripped tail reads as {} on the record. The
        // whitelisted parse is the trust boundary (ADR-0196 §2.1/§2.3): the
        // canonical tail carries exactly what the whitelists admit, in
        // stable order — never the model's raw JSON — and no field is ever
        // synthesized from data the model did not produce. Fields are
        // included only when the parse produced them (veto_dissent only when
        // true); `seat` is always included (the caller knows agentKey).
        const tail: Record<string, unknown> = {};
        if (parsed.recommendation) tail.recommendation = parsed.recommendation;
        if (parsed.vetoDissent === true) tail.veto_dissent = true;
        if (parsed.confidence !== undefined) tail.confidence = parsed.confidence;
        tail.seat = agentKey;
        if (parsed.criteriaScores) tail.criteria_scores = parsed.criteriaScores;
        if (parsed.respondsTo !== undefined) tail.responds_to = parsed.respondsTo;
        if (parsed.stanceChanged !== undefined) tail.stance_changed = parsed.stanceChanged;
        if (parsed.issues !== undefined) tail.issues = parsed.issues;
        return { ...parsed, positionMd: `${parsed.positionMd}\n<!--position-meta:${JSON.stringify(tail)}-->` };
      }
      // Unparseable reply — honest degradation, no fabricated verdict: the
      // raw text is stored with NO marker and NO synthesized fields (an
      // omitted or malformed model tail stays an inert per-seat signal).
      return { positionMd: text.trim() };
    } catch (err) {
      // LLM outage mid-deliberation must not kill the run; emit an explicit
      // degraded position so the round record shows the failure happened.
      const msg = err instanceof Error ? err.message : String(err);
      return {
        positionMd: committeeText(outputLocale, "position.degraded", { agentKey, message: msg }),
      };
    }
  };
}

/**
 * Turn-engine LLM caller (ADR-0204): committee.turn for a seat's move or vote,
 * committee.consensus for the chair's proposal. Returns the RAW model text —
 * the engine parses and validates it (zod) and retries once. UNLIKE the
 * position agent above it never degrades: an LLM or transport error throws, so
 * the meeting stops with failed_at instead of recording a fabricated "degraded"
 * turn (no silent fallback, design §14.2). maxTokens carries >= 2x headroom over
 * the 40-120 word utterance so Korean JSON is never cut mid-object.
 */
export function makeLlmTurnCaller(): CallTurn {
  return async (req) => {
    const outputLocale = req.outputLocale ?? defaultLocale;
    const key: PromptKey | TemplateKey =
      req.kind === "consensus" ? "committee.consensus" : req.kind === "vote" ? "committee.turn.vote" : "committee.turn";
    const rendered: RenderPromptResult = req.rendered ?? renderPrompt(key, { outputLocale, agentKey: req.agentKey });
    const messages =
      req.rendered && req.rendered.messages.some((m) => m.role === "user")
        ? rendered.messages
        : [...rendered.messages, { role: "user" as const, content: req.prompt }];
    return complete(messages, {
      temperature: req.kind === "consensus" ? 0.2 : 0.4,
      maxTokens: req.kind === "consensus" ? 1200 : 800,
      agent: rendered.agent,
    });
  };
}
