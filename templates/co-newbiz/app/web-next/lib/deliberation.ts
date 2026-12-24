// Deliberation Engine (ADR-0096 §4 mode 2 / §6) — multi-round rebuttal debate,
// split out of agent-orchestrator.ts so the committee (steering committee,
// ADR-0097) and the committee-deliberation CLI (scripts/co-newbiz/committee-deliberation.ts)
// own one focused module.
//
//   runDeliberationRounds — Round 1: independent positions. Round 2+: each
//       member receives the FULL prior-round positions of all other members
//       verbatim (with CO_NEWBIZ_COMMITTEE_RESPONSIVE, ADR-0196: plus the
//       member's own previous position and a response contract). Positions recorded in agent_position per round. Consumers:
//       steering committee (lib/committee-session.ts), the committee CLI.
//   buildSynthesis        — the dissent rule (ADR-0096 §6), pure and
//       unit-testable; veto-dissent positions are copied VERBATIM into
//       gate_evaluation.dissent_json — never summarized, enforced in code.
//
// Boundaries carried over from the orchestrator (design of record):
//   - The engine writes PROPOSALS only. The final synthesis is a
//     gate_evaluation row; the human go/hold/kill lives in gate_decision
//     (ADR-0094, the sole human-confirmation ledger). The `decision` table
//     (0045) is explicitly NOT used (ADR-0096 §5) and is never written here.
//   - Member LLM execution is an injected strategy (callAgent) so unit tests
//     inject fakes and deployments choose deterministic vs LLM seats.
//   - process_run bookkeeping (insertProcessRun / finishProcessRun / nowIso)
//     is shared infrastructure re-exported from agent-orchestrator.ts.
import { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import {
  finishProcessRun,
  insertProcessRun,
  nowIso,
  type Recommendation,
  type RunOpts,
  type RunStatus,
  type EntityRef,
  type CallAgent,
  type PositionResponse,
} from "./agent-orchestrator.ts";
import { isCommitteeResponsive } from "./committee-flags.ts";
import { renderPrompt } from "./prompts.ts";
import { committeeText } from "./committee-text.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";
// Type-only import (design §9.2, F2): deliberation.ts is the SSOT for the
// chair-pass result types, and committee-minutes-schema.ts imports only zod —
// no cycle in either direction.
import type { AnyMinutesJson } from "./committee-minutes-schema.ts";

export interface DeliberationPosition {
  /** agent_key for agent members; registry key for human members. */
  memberKey: string;
  memberType?: "agent" | "human";
  /** Required for human members (app_user.user_id). */
  humanUserId?: string;
  positionMd: string;
  confidence?: number;
  recommendation?: Recommendation;
  vetoDissent?: boolean;
  /** ADR-0196 responsive-round fields (optional, allowlisted at parse time). */
  respondsTo?: PositionResponse[];
  stanceChanged?: boolean;
  issues?: string[];
}
export interface CommitteeMember {
  agentKey: string;
  memberType?: "agent" | "human";
  humanUserId?: string;
}
export interface SynthesisInput {
  recommendation: Recommendation;
  rationale: string;
  criteriaJson?: string;
  score?: number;
  evidenceJson?: string;
}
export type SynthesizeFn = (positions: DeliberationPosition[]) => SynthesisInput | Promise<SynthesisInput>;

export interface DeliberationResult {
  processRunId: string;
  rounds: Array<{ round: number; positions: DeliberationPosition[] }>;
  evaluation: {
    gateEvaluationId: string;
    gate: string;
    recommendation: Recommendation;
    dissentJson: string | null;
  } | null;
  /** ADR-0196 phase B — chair agenda pass result when the hook ran. */
  agenda?: AgendaPassResult;
  /** ADR-0196 phase B — chair minutes pass result when the hook ran. */
  minutesDraft?: MinutesPassResult;
  status: RunStatus;
}

export interface RunDeliberationOpts extends RunOpts {
  committeeKey: string;
  /** Committee seats, in speaking order. Agent members by default. */
  agents: CommitteeMember[];
  rounds: number;
  topic: string;
  /** Injected member executor — required (no hidden LLM dependency). */
  callAgent: CallAgent;
  /** Gate the synthesized evaluation proposes against (0045 CHECK enum). */
  gate?: "screening" | "pre_fs" | "target_screening" | "fs" | "dd" | "entity_ic" | "group_ic";
  /** Chair override; default synthesis uses buildSynthesis (dissent rule). */
  synthesize?: SynthesizeFn;
  /** evaluated_by for the gate_evaluation row; default is the standing chair. */
  chair?: string;
  /**
   * Chair agenda for rounds 2+ (ADR-0196 §2.2). Accepted and threaded into the
   * round prompt; generating it is a later phase, so callers pass it
   * explicitly or omit it.
   */
  agenda?: AgendaIssue[];
  /**
   * Chair agenda pass (ADR-0196 §2.2, phase B) — run once after round 1 when
   * rounds >= 2; its agenda threads into the round 2+ prompts. Injected by
   * the caller (committee-session.ts, the CLI) so this engine stays
   * DB/LLM-agnostic; null/throwing hooks simply skip the pass.
   */
  chairAgendaPass?: (ctx: {
    processRunId: string;
    topic: string;
    round1Positions: DeliberationPosition[];
  }) => Promise<AgendaPassResult | null>;
  /**
   * Chair minutes pass (ADR-0196 §2.3, phase B) — run once after the
   * gate_evaluation insert; its result is persisted by the caller into
   * process_run.meta_json. Never fails the run.
   */
  chairMinutesPass?: (ctx: {
    processRunId: string;
    topic: string;
    rounds: DeliberationPosition[][];
    agenda: AgendaIssue[];
    evaluation: { recommendation: Recommendation; dissentJson: string | null };
  }) => Promise<MinutesPassResult | null>;
  /**
   * Adopt an EXISTING process_run row (the committee session shell) instead of
   * inserting an engine run of the engine's own. Positions and the
   * gate_evaluation row are then written under that id from the first call,
   * so a poll of the session sees finished positions while it is still
   * convening. With this set the CALLER owns the run's status lifecycle: the
   * engine neither finishes the run on success nor marks it failed on error.
   */
  processRunId?: string;
  /**
   * Live-progress hook (design 2026-11-20 §4.2). Fired before each member
   * speaks and at each phase change; a throwing hook never fails the run.
   */
  onProgress?: (ev: DeliberationProgressEvent) => void;
}

/** Engine-level progress event; committee-session.ts maps it to MeetingProgress. */
export interface DeliberationProgressEvent {
  phase: "agenda" | "discussion" | "consensus" | "minutes";
  /** discussion: 1-based round being written. */
  round?: number;
  roundCount: number;
  /** discussion: the seat (member key) about to speak. */
  speakerSeat?: string;
  /** Positions persisted so far across all rounds. */
  turnCount: number;
  /** Positions the run is expected to produce (rounds x members). */
  turnBudget: number;
}

// Single source of truth (design §9.2, F2): both chair-pass result types live
// here — the lower-level engine, already upstream of committee-chair.ts
// (which re-exports them; declaring them there too would let the two
// declarations drift, as §8.16 recorded). The committee-chair implementation
// always sets `degradedResolutions`, but the engine's injected-hook contract
// is broader, so the field stays optional in the shared type.
export interface AgendaPassResult {
  agenda: AgendaIssue[];
  source: "llm" | "fallback";
  model?: string;
  promptVersion: string;
  inputHash: string;
  createdAt: string;
  /** Turn engine: how the per-issue participants were chosen (the fallback is logged, never silent). */
  participantsMeta?: { source: "llm" | "fallback" | "mixed"; fallback_issue_ids: string[]; notes: string[] };
}

export interface MinutesPassResult {
  /** v1 (round engine) or v2 (turn engine, ADR-0204 phase 3) minutes JSON; v2 carries `version: 2`. */
  json: AnyMinutesJson;
  fallback: boolean;
  model?: string;
  promptVersion: string;
  inputHash: string;
  createdAt: string;
  /** Design §8.6: silently-filled resolution count from the chair minutes
   * pass (0 for fallback drafts). Persisted by the caller as the
   * minutes_draft.degraded_resolutions sibling meta key. Optional in this
   * shared engine-level type — the chair's own runChairMinutes always sets it. */
  degradedResolutions?: number;
}

/** One chair-proposed discussion issue (ADR-0196 §2.2). */
/** One seat the chair named for an issue, with the one-line reason (turn engine, ADR-0204). */
export interface AgendaParticipant {
  seat: string;
  reason: string;
}

export interface AgendaIssue {
  id: string;
  title: string;
  raisedBy?: string[];
  contested?: boolean;
  /** Turn engine: the 3-5 seats that take discussion turns on this issue (veto seats always included). */
  participants?: AgendaParticipant[];
}

export interface DeliberationPromptOpts {
  /** Force responsive rounds on/off; default reads CO_NEWBIZ_COMMITTEE_RESPONSIVE. */
  responsive?: boolean;
  /** Chair agenda shown in rounds 2+ of a responsive prompt. */
  agenda?: AgendaIssue[];
  /** Override the peer-text paste cap (tokens); default PEER_PASTE_TOKEN_CAP. */
  peerTokenCap?: number;
  /** Session output locale (the convener's locale, Q4); defaults to defaultLocale. */
  outputLocale?: Locale;
}

/**
 * Peer-text paste cap for responsive rounds (ADR-0196 §2.6): when the peers'
 * prior-round text would exceed this, only the LATEST prior round stays
 * verbatim and earlier rounds collapse to their position-meta lines. The
 * latest round is always delivered in full (ADR-0096 §4).
 */
export const PEER_PASTE_TOKEN_CAP = 6000;

/**
 * Cheap, dependency-free token estimate that errs high for Hangul: ASCII ≈ 4
 * chars/token, everything else ≈ 1.5 chars/token.
 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) ch.charCodeAt(0) < 128 ? ascii++ : other++;
  return Math.ceil(ascii / 4 + other / 1.5);
}

const META_TAIL_RE = /<!--position-meta:\s*(\{[\s\S]*?\})\s*-->/;

/** A peer's position-meta line for a collapsed (over-cap) earlier round. */
function peerMetaLine(p: DeliberationPosition): string {
  const m: Record<string, unknown> = {};
  if (p.recommendation) m.recommendation = p.recommendation;
  if (p.confidence !== undefined) m.confidence = p.confidence;
  if (p.vetoDissent) m.veto_dissent = true;
  if (p.respondsTo && p.respondsTo.length > 0) m.responds_to = p.respondsTo;
  if (p.stanceChanged !== undefined) m.stance_changed = p.stanceChanged;
  if (p.issues && p.issues.length > 0) m.issues = p.issues;
  if (Object.keys(m).length > 0) return `- ${p.memberKey}: ${JSON.stringify(m)}`;
  // Positions replayed from storage keep their tail inside the text.
  const tail = p.positionMd.match(META_TAIL_RE);
  return `- ${p.memberKey}: ${tail ? tail[1] : "(no position-meta)"}`;
}

/** Preformatted data blocks (English labels) passed into committee.position.prompt. */
function deliberationBlocks(
  member: CommitteeMember,
  priorRounds: DeliberationPosition[][],
  round: number,
  opts: DeliberationPromptOpts,
): { agendaBlock: string; ownBlock: string; peersBlock: string; peers: string[] } {
  const responsive = (opts.responsive ?? isCommitteeResponsive()) && round >= 2;
  const agenda = opts.agenda && opts.agenda.length > 0 ? opts.agenda : undefined;
  let agendaBlock = "";
  if (responsive && agenda) {
    const lines = ["## Agenda issues (chair proposal)"];
    for (const issue of agenda) {
      const tags = [
        issue.contested ? "contested" : null,
        issue.raisedBy && issue.raisedBy.length > 0 ? `Raised by: ${issue.raisedBy.join(", ")}` : null,
      ].filter(Boolean);
      lines.push(`- ${issue.id}: ${issue.title}${tags.length > 0 ? ` (${tags.join("; ")})` : ""}`);
    }
    agendaBlock = lines.join("\n");
  }
  let ownBlock = "";
  if (responsive) {
    for (let i = priorRounds.length - 1; i >= 0; i--) {
      const own = priorRounds[i].find((p) => p.memberKey === member.agentKey);
      if (own) {
        ownBlock = `## My previous position (round ${i + 1})\n${own.positionMd}`;
        break;
      }
    }
  }
  const peerLines: string[] = [];
  const peerKeys: string[] = [];
  if (!responsive) {
    if (round >= 2) {
      for (let i = 0; i < priorRounds.length; i++) {
        const others = priorRounds[i].filter((p) => p.memberKey !== member.agentKey);
        if (others.length === 0) continue;
        peerLines.push(`## Other members' prior-round positions — round ${i + 1} (full text)`);
        for (const p of others) {
          peerKeys.push(p.memberKey);
          peerLines.push("", `### ${p.memberKey}`, p.positionMd);
        }
        peerLines.push("");
      }
    }
  } else {
    const peersByRound = priorRounds.map((prior) => prior.filter((p) => p.memberKey !== member.agentKey));
    const cap = opts.peerTokenCap ?? PEER_PASTE_TOKEN_CAP;
    const totalTokens = peersByRound.reduce(
      (n, others) => n + others.reduce((m, p) => m + estimateTokens(p.positionMd), 0),
      0,
    );
    const collapseEarlier = totalTokens > cap;
    const latestIndex = peersByRound.length - 1;
    peersByRound.forEach((others, i) => {
      if (others.length === 0) return;
      for (const p of others) if (!peerKeys.includes(p.memberKey)) peerKeys.push(p.memberKey);
      if (collapseEarlier && i < latestIndex) {
        peerLines.push(`## Other members' prior-round positions — round ${i + 1} (meta only due to the length cap)`);
        for (const p of others) peerLines.push(peerMetaLine(p));
        return;
      }
      peerLines.push(`## Other members' prior-round positions (full text) — round ${i + 1}`);
      for (const p of others) {
        peerLines.push("", `### ${p.memberKey}`, p.positionMd);
      }
    });
  }
  return { agendaBlock, ownBlock, peersBlock: peerLines.join("\n").trim(), peers: peerKeys };
}

/**
 * Member prompt (ADR-0196 responsive rounds; ADR-0230 registry v3): the
 * instruction prose lives in the English registry entry
 * `committee.position.prompt`; this function only formats data blocks and
 * renders the template for the session output locale.
 */
export function deliberationPrompt(
  member: CommitteeMember,
  topic: string,
  priorRounds: DeliberationPosition[][],
  round: number,
  opts: DeliberationPromptOpts = {},
): string {
  const outputLocale = opts.outputLocale ?? defaultLocale;
  const responsive = (opts.responsive ?? isCommitteeResponsive()) && round >= 2;
  const { agendaBlock, ownBlock, peersBlock, peers } = deliberationBlocks(member, priorRounds, round, opts);
  const memberName = member.memberType === "human" ? (member.humanUserId ?? member.agentKey) : member.agentKey;
  const rendered = renderPrompt("committee.position.prompt", {
    outputLocale,
    agentKey: member.agentKey,
    params: {
      memberName,
      topic,
      agendaBlock,
      ownBlock,
      peersBlock,
      hasAgenda: agendaBlock !== "",
      hasOwn: ownBlock !== "",
      hasPeers: peersBlock !== "",
      responsive,
      round,
      namedCount: Math.min(2, peers.length),
      peers: peers.join(", "),
    },
  });
  return rendered.messages.find((m) => m.role === "user")?.content ?? "";
}

/**
 * Write an agent_position row, enforcing the 0065 app-layer invariant:
 * EXACTLY ONE of agent_key | human_user_id non-null. Deliberate trade
 * (ADR-0096 §2): no cross-column CHECK — this one line is the enforcement.
 */
function insertPosition(processRunId: string, position: DeliberationPosition, round: number): void {
  const isHuman = position.memberType === "human";
  const agentKey = isHuman ? null : position.memberKey;
  const humanUserId = isHuman ? (position.humanUserId ?? position.memberKey) : null;
  if (isHuman && !humanUserId) {
    throw new Error(`agent_position invariant violation: human member '${position.memberKey}' has no human_user_id`);
  }
  getDb().run(
    `INSERT INTO agent_position (id, process_run_id, member_type, agent_key, human_user_id, position_md, confidence, round, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      ulid(),
      processRunId,
      position.memberType ?? "agent",
      agentKey,
      humanUserId,
      position.positionMd,
      position.confidence ?? null,
      round,
      nowIso(),
    ],
  );
}

/**
 * Multi-round deliberation. Round 1: independent positions. Round 2+: each
 * member's prompt INCLUDES the full prior-round positions of all other
 * members verbatim. Every position is recorded in agent_position per round.
 * Final: chair synthesis into one gate_evaluation row — a PROPOSED
 * recommendation; the human decision is still gate_decision's alone.
 */
export async function runDeliberationRounds(entity: EntityRef, opts: RunDeliberationOpts): Promise<DeliberationResult> {
  const rounds: DeliberationResult["rounds"] = [];
  const priorRounds: DeliberationPosition[][] = [];
  const adopted = opts.processRunId !== undefined;
  const runId = opts.processRunId ?? insertProcessRun(entity, opts.stage ?? opts.committeeKey, opts);
  const roundCount = Math.max(1, opts.rounds);
  const turnBudget = roundCount * opts.agents.length;
  let turnCount = 0;
  const emit = (ev: Omit<DeliberationProgressEvent, "roundCount" | "turnCount" | "turnBudget">): void => {
    if (!opts.onProgress) return;
    try {
      opts.onProgress({ ...ev, roundCount, turnCount, turnBudget });
    } catch {
      // progress is observability only — it never fails the run
    }
  };

  try {
    let agendaResult: AgendaPassResult | undefined;
    for (let round = 1; round <= roundCount; round++) {
      const roundPositions: DeliberationPosition[] = [];
      for (const member of opts.agents) {
        emit({ phase: "discussion", round, speakerSeat: member.agentKey });
        const prompt = deliberationPrompt(member, opts.topic, priorRounds, round, {
          agenda: opts.agenda ?? agendaResult?.agenda,
          outputLocale: opts.outputLocale,
        });
        const out = await opts.callAgent(member.agentKey, prompt, { outputLocale: opts.outputLocale });
        const position: DeliberationPosition = {
          memberKey: member.agentKey,
          memberType: member.memberType ?? "agent",
          humanUserId: member.humanUserId,
          positionMd: out.positionMd,
          confidence: out.confidence,
          recommendation: out.recommendation,
          vetoDissent: out.vetoDissent,
          ...(out.respondsTo !== undefined ? { respondsTo: out.respondsTo } : {}),
          ...(out.stanceChanged !== undefined ? { stanceChanged: out.stanceChanged } : {}),
          ...(out.issues !== undefined ? { issues: out.issues } : {}),
        };
        insertPosition(runId, position, round);
        turnCount += 1;
        roundPositions.push(position);
      }
      rounds.push({ round, positions: roundPositions });
      priorRounds.push(roundPositions);
      // Chair agenda pass (ADR-0196 section 2.2): once, after round 1, when
      // the committee runs 2+ rounds. A null/throwing hook skips the pass;
      // the agenda then threads into every round 2+ prompt above.
      if (round === 1 && roundCount >= 2 && opts.chairAgendaPass) {
        emit({ phase: "agenda", round });
        try {
          agendaResult =
            (await opts.chairAgendaPass({ processRunId: runId, topic: opts.topic, round1Positions: roundPositions })) ??
            undefined;
        } catch {
          agendaResult = undefined; // a chair pass never fails the run
        }
      }
    }

    const finalPositions = rounds[rounds.length - 1].positions;
    emit({ phase: "consensus" });
    const synthesis = opts.synthesize
      ? await opts.synthesize(finalPositions)
      : await Promise.resolve(defaultSynthesis(finalPositions, opts.outputLocale));

    const evalId = ulid();
    const dissentJson = buildSynthesis(finalPositions).dissent_json; // dissent rule — never summarized
    getDb().run(
      `INSERT INTO gate_evaluation (id, process_run_id, gate, criteria_json, score, evidence_json, recommendation, evaluated_by, created_at, dissent_json)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        evalId,
        runId,
        opts.gate ?? "screening",
        synthesis.criteriaJson ??
          JSON.stringify({ committee: opts.committeeKey, rounds: opts.rounds, topic: opts.topic }),
        synthesis.score ?? null,
        synthesis.evidenceJson ?? null,
        synthesis.recommendation,
        opts.chair ?? "process-governance-manager",
        nowIso(),
        dissentJson,
      ],
    );
    let minutesDraft: MinutesPassResult | undefined;
    if (opts.chairMinutesPass) {
      emit({ phase: "minutes" });
      try {
        minutesDraft =
          (await opts.chairMinutesPass({
            processRunId: runId,
            topic: opts.topic,
            rounds: priorRounds,
            agenda: opts.agenda ?? agendaResult?.agenda ?? [],
            evaluation: { recommendation: synthesis.recommendation, dissentJson },
          })) ?? undefined;
      } catch {
        minutesDraft = undefined; // a chair pass never fails the run
      }
    }
    if (!adopted) finishProcessRun(runId, "done");
    return {
      processRunId: runId,
      rounds,
      evaluation: {
        gateEvaluationId: evalId,
        gate: opts.gate ?? "screening",
        recommendation: synthesis.recommendation,
        dissentJson,
      },
      ...(agendaResult ? { agenda: agendaResult } : {}),
      ...(minutesDraft ? { minutesDraft } : {}),
      status: "done",
    };
  } catch (err) {
    if (!adopted) finishProcessRun(runId, "failed");
    throw err;
  }
}

/** Default chair synthesis: majority recommendation + recorded rationale. */
function defaultSynthesis(positions: DeliberationPosition[], locale: Locale = defaultLocale): SynthesisInput {
  const { recommendation } = buildSynthesis(positions);
  return {
    recommendation,
    rationale: committeeText(locale, "position.synthesis_rationale", {
      count: positions.length,
      recommendation,
    }),
  };
}

// ---------------------------------------------------------------------------
// buildSynthesis — the dissent rule (ADR-0096 §6), pure and unit-testable
// ---------------------------------------------------------------------------

export interface SynthesisPositionInput {
  memberKey: string;
  positionMd: string;
  recommendation?: Recommendation;
  vetoDissent?: boolean;
}
export interface SynthesisOutput {
  recommendation: Recommendation;
  dissent_json: string | null;
  dissents: Array<{ member_key: string; position_md: string }>;
}

/**
 * Majority recommendation across positions that state one (tie or no stated
 * recommendation → 'hold'). Any position flagged veto_dissent whose
 * recommendation DIFFERS from the majority is a dissent and is copied into
 * dissent_json VERBATIM — position_md is never summarized, averaged, or
 * otherwise compressed. Enforced here, in code, not left to the chair model.
 */
export function buildSynthesis(
  positions: SynthesisPositionInput[],
  _opts: { vetoDissentKeys?: string[] } = {},
): SynthesisOutput {
  const tally = new Map<Recommendation, number>();
  for (const p of positions) {
    if (p.recommendation) tally.set(p.recommendation, (tally.get(p.recommendation) ?? 0) + 1);
  }
  let majority: Recommendation = "hold";
  let best = 0;
  let ties = 0;
  for (const rec of ["go", "hold", "kill"] as Recommendation[]) {
    const n = tally.get(rec) ?? 0;
    if (n > best) {
      best = n;
      majority = rec;
      ties = 1;
    } else if (n === best && n > 0) {
      ties += 1;
    }
  }
  if (ties > 1) majority = "hold"; // no strict majority → hold (conservative default)

  const dissents = positions
    .filter((p) => p.vetoDissent && p.recommendation !== undefined && p.recommendation !== majority)
    .map((p) => ({ member_key: p.memberKey, position_md: p.positionMd })); // verbatim

  return {
    recommendation: majority,
    dissents,
    dissent_json: dissents.length > 0 ? JSON.stringify(dissents) : null,
  };
}
