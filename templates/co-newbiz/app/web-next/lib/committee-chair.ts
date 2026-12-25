// committee-chair — the chair's facilitation passes (ADR-0196 §2.2 / §2.3,
// phase B): the agenda pass after round 1 and the minutes pass at session
// end. Recorder-pattern throughout (ADR-0053/0097): both passes PROPOSE,
// neither votes, and neither has a write path to the ADR-0096 §6 dissent or
// to the recommendation — the minutes schema has no field for either, and
// dissent is rendered verbatim from dissent_json.
//
// LLM first (committee.agenda / committee.minutes prompts, temperature 0.2 —
// carried on anthropic/gemini request bodies only; the openai-compatible/custom
// branch omits temperature per design 2026-11-13-llm-max-completion-tokens §8.3),
// deterministic fallback always available: the agenda fallback reads the
// round-1 criteria scorecards (spread >= 2) plus a split-recommendation
// issue; the minutes fallback builds a thinner discussion from the
// `responds_to` tails alone. A budget/rate-limit/outage error NEVER fails
// the run — it degrades to the fallback and is marked `fallback: true`.
//
// This module is DB-free on purpose: callers (committee-session.ts, the CLI)
// load ChairPositionRow[] from agent_position and persist the result into
// process_run.meta_json (design §2.5, storage option S2 — no migration).
import { createHash } from "node:crypto";
import { parsePositionMeta, makeLlmChairAgenda, makeLlmChairMinutes, makeLlmChairMinutesV2 } from "./committee-llm.ts";
import { committeeSeatsUseLlm } from "./committee-agents.ts";
import {
  ensureAgendaParticipants,
  isTurnText,
  scrubSeatKeys,
  type SeatInfo,
  type SeatNamer,
  type TurnRecord,
} from "./committee-turns.ts";
import {
  MINUTES_V2_PROMPT_VERSION,
  assembleMinutesV2,
  buildMinutesV2Material,
  collectIssueFacts,
  liveFingerprint,
  resolveMinutesV2Selection,
  type MinutesV2Input,
  type ResolvedSelection,
} from "./committee-minutes-v2.ts";
import { getProviderConfig } from "./llm.ts";
import { renderPrompt } from "./prompts.ts";
import { committeeText } from "./committee-text.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";
import {
  committeeMinutesSchema,
  minutesV2LlmOutputSchema,
  resolveMinutesDraft,
  type AnyMinutesJson,
  type CommitteeMinutesJson,
} from "./committee-minutes-schema.ts";
// Design §9.2 (F2): the chair-pass result types' SSOT is deliberation.ts (the
// lower-level engine, already upstream). This module re-exports them so the
// existing import sites keep working; the local duplicates are gone.
import type { AgendaIssue, AgendaPassResult, MinutesPassResult } from "./deliberation.ts";
import type { AgentCallResult } from "./agent-orchestrator.ts";

export type { AgendaPassResult, MinutesPassResult };

// @2 (2026-11-21, ADR-0204): the opening agenda also names 3-5 participant seats per issue
// (one-line reason each, veto / mandatory-review seats always included) when the user
// message carries a seat roster; the round-engine pass (no roster) is unchanged.
export const AGENDA_PROMPT_VERSION = "committee.agenda@2";
// @2 (2026-11-10, design §8.5): the committee.minutes prompt gained the
// resolution decision rule (agreed/narrowed/unresolved + dissent-orthogonality)
// inside the existing 5-section skeleton; stored drafts are distinguishable
// by this version string.
export const MINUTES_PROMPT_VERSION = "committee.minutes@2";

/** One position as the chair passes see it: an agent_position row whose
 * position-meta tail is parsed by the chair passes when needed. */
export interface ChairPositionRow {
  id: string;
  seat: string;
  memberType: string;
  round: number;
  positionMd: string;
}

/** Stored form of the agenda provenance in process_run.meta_json.agenda_meta. */
export interface AgendaMeta {
  source: "llm" | "fallback" | "human_edited";
  model?: string;
  prompt_version: string;
  input_hash: string;
  created_at: string;
  /** Turn engine: how the per-issue participants were chosen. A fallback is never silent — the
   * issues it covered and why are recorded here. */
  participants?: { source: "llm" | "fallback" | "mixed"; fallback_issue_ids: string[]; notes: string[] };
}

/** Stored form of the minutes draft in process_run.meta_json.minutes_draft (S2). */
export interface MinutesDraft {
  /** v1 (round engine, no `version`) or v2 (turn engine, `version: 2`) — readers branch on isMinutesV2. */
  json: AnyMinutesJson;
  fallback: boolean;
  model?: string;
  prompt_version: string;
  input_hash: string;
  created_at: string;
  /** Design §8.6: a SIBLING of `json` — never inside the zod-validated JSON,
   * so the stored shape stays stable. Present (integer >= 0, 0 included) on
   * every LLM-pass draft; ABSENT on fallback drafts and pre-amendment
   * sessions. */
  degraded_resolutions?: number;
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

/** sha256 over the ordered position ids+texts, the agenda, prompt version,
 * and model (ADR-0196 §2.6) — the regeneration eligibility key. */
export function chairInputHash(parts: unknown[]): string {
  const h = createHash("sha256");
  h.update(stableJson(parts));
  return h.digest("hex");
}

function llmModel(): string | undefined {
  // Same seam as the committee seats: the chair passes reach the LLM only
  // when the bootstrap registered the call-agent factory AND the provider is
  // configured — a configured provider alone must never change behavior.
  if (!committeeSeatsUseLlm()) return undefined;
  const cfg = getProviderConfig();
  return cfg ? (cfg.model ?? "unknown") : undefined;
}

/** The position-meta tail fields the chair passes read. */
type PositionMetaTail = Partial<
  Pick<
    AgentCallResult,
    "recommendation" | "vetoDissent" | "confidence" | "criteriaScores" | "respondsTo" | "stanceChanged" | "issues"
  >
>;

function parseMeta(row: ChairPositionRow): PositionMetaTail {
  return parsePositionMeta(row.positionMd) ?? {};
}

// ── Agenda pass (§2.2) ─────────────────────────────────────────────────────

const CRITERIA_KEYS = [
  "control_need",
  "capability_criticality",
  "market_uncertainty",
  "integration_capacity",
  "speed_to_capability",
] as const;

/**
 * Deterministic agenda fallback: one issue per criterion whose score spread
 * across round-1 seats is 2 or more, plus "Overall recommendation" when the
 * stated recommendations are split. At most 5 issues, ids I1..I5. Titles come
 * from payload.committee.agenda.* in the session output locale.
 */
export function computeAgendaFallback(rows: ChairPositionRow[], outputLocale: Locale = defaultLocale): AgendaIssue[] {
  const latest = new Map<string, ChairPositionRow>();
  // Turn-engine rows (ADR-0204) are not round positions: `round` there is the issue ordinal and
  // there is no scorecard, so they never feed the round-1 criteria fallback.
  for (const r of [...rows].sort((a, b) => a.round - b.round)) if (!isTurnText(r.positionMd)) latest.set(r.seat, r);
  const issues: AgendaIssue[] = [];
  for (const criterion of CRITERIA_KEYS) {
    const votes: Array<{ seat: string; v: number }> = [];
    for (const r of latest.values()) {
      const v = parseMeta(r).criteriaScores?.[criterion];
      if (typeof v === "number") votes.push({ seat: r.seat, v });
    }
    if (votes.length < 2) continue;
    const min = Math.min(...votes.map((x) => x.v));
    const spread = Math.max(...votes.map((x) => x.v)) - min;
    if (spread < 2) continue;
    issues.push({
      id: `I${issues.length + 1}`,
      title: committeeText(outputLocale, "agenda.criteria_issue", {
        label: committeeText(outputLocale, `criteria.${criterion}`),
        spread,
      }),
      raisedBy: votes
        .filter((x) => x.v <= min + 1)
        .map((x) => x.seat)
        .slice(0, 3),
      contested: true,
    });
    if (issues.length >= 5) return issues;
  }
  const recs = new Set([...latest.values()].map((r) => parseMeta(r).recommendation).filter(Boolean));
  if (recs.size > 1 && issues.length < 5) {
    issues.push({
      id: `I${issues.length + 1}`,
      title: committeeText(outputLocale, "agenda.recommendation_split", { recs: [...recs].sort().join("/") }),
      contested: true,
    });
  }
  return issues;
}

function parseAgendaIssues(raw: unknown, withParticipants = false): AgendaIssue[] | null {
  const arr = (raw as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(arr) || arr.length < 2) return null;
  const clean: AgendaIssue[] = [];
  for (const item of arr.slice(0, 5)) {
    if (!item || typeof item !== "object") continue;
    const { id, title, raised_by, contested, participants } = item as Record<string, unknown>;
    if (typeof id !== "string" || !/^I\d{1,2}$/.test(id) || typeof title !== "string" || title.trim() === "") continue;
    clean.push({
      id,
      title: title.trim(),
      ...(Array.isArray(raised_by)
        ? { raisedBy: raised_by.filter((s): s is string => typeof s === "string").slice(0, 8) }
        : {}),
      ...(contested === true ? { contested: true } : {}),
      // Raw participants (seat + reason); validated against the committee's seats by ensureAgendaParticipants.
      ...(withParticipants && Array.isArray(participants)
        ? {
            participants: participants.flatMap((p) => {
              const { seat, reason } = (p ?? {}) as Record<string, unknown>;
              return typeof seat === "string" ? [{ seat, reason: typeof reason === "string" ? reason : "" }] : [];
            }),
          }
        : {}),
    });
  }
  return clean.length >= 2 ? clean : null;
}

/** Pull the outermost JSON object out of a reply that may carry prose/fences. */
function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * The chair agenda pass. LLM (committee.agenda, temperature 0.2, 2–5 issues)
 * with the deterministic fallback on any failure — including no LLM
 * configured, budget/rate-limit errors, or a malformed reply.
 */
export async function runChairAgenda(opts: {
  topic: string;
  rows: ChairPositionRow[];
  /** Turn engine (ADR-0204): the agenda is drafted BEFORE any seat speaks, from the topic alone. */
  opening?: boolean;
  /** Turn engine: the committee's seats (registry order). With a roster the pass also names participants per issue. */
  roster?: readonly SeatInfo[];
  /** Session output locale (the convener's locale, Q4); defaults to defaultLocale. */
  outputLocale?: Locale;
}): Promise<AgendaPassResult> {
  const createdAt = new Date().toISOString();
  const outputLocale = opts.outputLocale ?? defaultLocale;
  const model = llmModel();
  let source: "llm" | "fallback" = "fallback";
  let agenda: AgendaIssue[] | null = null;
  if (model) {
    try {
      const call = makeLlmChairAgenda(outputLocale);
      const material = opts.rows
        .map((r) => `### ${r.seat} (round ${r.round}, position ${r.id})\n${r.positionMd}`)
        .join("\n\n");
      const roster = rosterSection(opts.roster);
      const text = await call({
        topic: opts.topic,
        material,
        opening: opts.opening === true,
        withPositions: opts.opening !== true,
        hasRoster: roster !== "",
        roster,
      });
      agenda = parseAgendaIssues(extractJson(text), (opts.roster?.length ?? 0) > 0);
      if (agenda && (opts.roster?.length ?? 0) > 0) {
        // The chair names participants in its own words; scrub leaked agent keys out of the reasons.
        const keys = (opts.roster ?? []).map((r) => r.key);
        agenda = agenda.map((a) => ({
          ...a,
          ...(a.participants
            ? { participants: a.participants.map((p) => ({ seat: p.seat, reason: scrubSeatKeys(p.reason, keys) })) }
            : {}),
        }));
      }
      if (agenda) source = "llm";
    } catch {
      agenda = null; // budget/rate-limit/outage → deterministic fallback
    }
  }
  agenda ??= computeAgendaFallback(opts.rows, outputLocale);
  const participantsMeta = withParticipants(agenda, source, opts.roster, outputLocale);
  agenda = participantsMeta?.agenda ?? agenda;
  return {
    agenda,
    source,
    ...(participantsMeta ? { participantsMeta: participantsMeta.meta } : {}),
    ...(source === "llm" && model ? { model } : {}),
    promptVersion: AGENDA_PROMPT_VERSION,
    inputHash: chairInputHash([
      opts.rows.map((r) => [r.id, r.positionMd]),
      opts.topic,
      AGENDA_PROMPT_VERSION,
      model ?? null,
      ...(opts.roster ? [opts.roster.map((r) => [r.key, r.mandatory === true])] : []),
    ]),
    createdAt,
  };
}

/** The seat roster data block of the opening-agenda message (English labels; instructions live in the registry template). */
function rosterSection(roster: readonly SeatInfo[] | undefined): string {
  if (!roster || roster.length === 0) return "";
  return roster
    .map((r) => `- ${r.key} | ${r.name}${r.role ? ` | ${r.role}` : ""}${r.mandatory ? " | mandatory (veto)" : ""}`)
    .join("\n");
}

/**
 * Attach validated participants to every issue (chair's own, else the
 * deterministic selection) and describe how they were chosen. Undefined when
 * no roster was given (round-engine pass).
 */
function withParticipants(
  agenda: AgendaIssue[],
  agendaSource: "llm" | "fallback",
  roster: readonly SeatInfo[] | undefined,
  outputLocale: Locale = defaultLocale,
): { agenda: AgendaIssue[]; meta: NonNullable<AgendaPassResult["participantsMeta"]> } | undefined {
  if (!roster || roster.length === 0) return undefined;
  const seats = roster.map((r) => r.key);
  const mandatory = roster.filter((r) => r.mandatory).map((r) => r.key);
  const info = new Map(roster.map((r) => [r.key, r] as const));
  const name = (key: string): string => info.get(key)?.name ?? key;
  const res = ensureAgendaParticipants(agenda, seats, mandatory, info, name, false, outputLocale);
  const all = res.fallbackIssueIds.length;
  const source = agendaSource === "fallback" || all === agenda.length ? "fallback" : all > 0 ? "mixed" : "llm";
  return {
    agenda: res.agenda,
    meta: { source, fallback_issue_ids: res.fallbackIssueIds, notes: res.notes },
  };
}

/**
 * Turn engine (ADR-0204): the opening agenda, drafted before the first turn.
 * LLM when available, else a single issue taken from the topic headline — a
 * meeting always has at least one issue to open. The result is a proposal;
 * the provenance (source / model / prompt version) is stored like the round
 * engine's agenda.
 */
export async function runChairOpeningAgenda(
  topic: string,
  roster?: readonly SeatInfo[],
  outputLocale: Locale = defaultLocale,
): Promise<AgendaPassResult> {
  const pass = await runChairAgenda({ topic, rows: [], opening: true, roster, outputLocale });
  if (pass.agenda.length > 0) return pass;
  const headline =
    topic
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? committeeText(outputLocale, "agenda.default_topic");
  const single = [{ id: "I1", title: headline.slice(0, 200) }];
  const wp = withParticipants(single, "fallback", roster, outputLocale);
  return { ...pass, agenda: wp?.agenda ?? single, ...(wp ? { participantsMeta: wp.meta } : {}) };
}

// ── Minutes pass (§2.3) ────────────────────────────────────────────────────

/** All agenda ids a position touches (its `issues` tail fields). */
function issuesOf(row: ChairPositionRow): string[] {
  return parseMeta(row).issues ?? [];
}

/**
 * Deterministic minutes fallback — thinner but true (design §2.3): the
 * discussion is built ONLY from the `responds_to` tails, grouped by issue.
 * Agreements and action items stay empty; `ask` acts surface as open
 * questions owned by the addressed seat.
 */
export function computeMinutesFallback(
  agenda: AgendaIssue[],
  rows: ChairPositionRow[],
  outputLocale: Locale = defaultLocale,
): CommitteeMinutesJson {
  const effective =
    agenda.length > 0
      ? agenda
      : [...new Set(rows.flatMap(issuesOf))]
          .sort()
          .map((id) => ({ id, title: committeeText(outputLocale, "agenda.issue_fallback", { id }) }));
  const byIssue = new Map<string, CommitteeMinutesJson["discussion"][number]>();
  for (const issue of effective) {
    byIssue.set(issue.id, { issue_id: issue.id, exchanges: [], resolution: "unresolved" });
  }
  const openQuestions: CommitteeMinutesJson["open_questions"] = [];
  for (const row of rows) {
    for (const resp of parseMeta(row).respondsTo ?? []) {
      const firstIssue = byIssue.keys().next().value;
      const issueId = resp.issue && byIssue.has(resp.issue) ? resp.issue : firstIssue;
      if (issueId === undefined) continue;
      const d = byIssue.get(issueId) as { exchanges: unknown[] };
      d.exchanges.push({
        seat: row.seat,
        act: resp.act,
        summary: `${row.seat} → ${resp.seat}: ${resp.act}`,
        position_ref: row.id,
      });
      if (resp.act === "ask")
        openQuestions.push({
          text: committeeText(outputLocale, "agenda.open_question", { from: row.seat, to: resp.seat }),
          owner_seat: resp.seat,
        });
    }
  }
  for (const d of byIssue.values()) {
    const acts = d.exchanges.map((e) => e.act);
    d.resolution =
      acts.length > 0 && acts.every((a) => a === "agree")
        ? "agreed"
        : acts.includes("rebut")
          ? "unresolved"
          : acts.length > 0
            ? "narrowed"
            : "unresolved";
  }
  return {
    agenda: effective.map(({ id, title }) => ({ id, title })),
    discussion: [...byIssue.values()],
    agreements: [],
    open_questions: openQuestions.slice(0, 20),
    action_items: [],
  };
}

/**
 * The chair minutes pass. Input: the session topic (design §8.4 — the pass
 * knows what meeting it is minuting), all rounds, the agenda, the
 * responds_to tails — never the recommendation as an authority and never the
 * dissent. Output: the zod-validated minutes JSON with fabricated refs and
 * non-session seats dropped. Any LLM failure degrades to the deterministic
 * fallback with `fallback: true`.
 */
export async function runChairMinutes(opts: {
  topic: string;
  agenda: AgendaIssue[];
  rows: ChairPositionRow[];
  seats: readonly string[];
  outputLocale?: Locale;
}): Promise<MinutesPassResult & { json: CommitteeMinutesJson }> {
  const createdAt = new Date().toISOString();
  const outputLocale = opts.outputLocale ?? defaultLocale;
  const model = llmModel();
  let json: CommitteeMinutesJson | null = null;
  let fallback = true;
  let degraded = 0;
  if (model) {
    try {
      const call = makeLlmChairMinutes(outputLocale);
      const agendaBlock = opts.agenda.map((i) => `- ${i.id}: ${i.title}`).join("\n");
      const positions = opts.rows
        .map((r) => {
          const m = parseMeta(r);
          const tail = {
            ...(m.recommendation ? { recommendation: m.recommendation } : {}),
            ...(m.respondsTo && m.respondsTo.length > 0 ? { responds_to: m.respondsTo } : {}),
            ...(m.stanceChanged !== undefined ? { stance_changed: m.stanceChanged } : {}),
            ...(m.issues && m.issues.length > 0 ? { issues: m.issues } : {}),
          };
          const body = r.positionMd.replace(/<!--position-meta:[\s\S]*?-->/g, "").trim();
          return `### ${r.seat} (round ${r.round}, position_ref=${r.id}, meta=${JSON.stringify(tail)})\n${body}`;
        })
        .join("\n");
      const text = await call({ topic: opts.topic, agenda: agendaBlock, positions });
      const parsedDraft = extractJson(text);
      const resolved = resolveMinutesDraft(parsedDraft, {
        knownSeats: [...new Set(opts.seats)],
        positionIds: opts.rows.map((r) => r.id),
        agendaIds: opts.agenda.map((a) => a.id),
      });
      if (resolved.draft) {
        json = resolved.draft;
        degraded = resolved.degraded;
        fallback = false;
      } else {
        // Schema violations are silent by design in resolveMinutesDraft —
        // surface them here so a systematically failing minutes pass is
        // diagnosable from the server log.
        const check = committeeMinutesSchema.safeParse(parsedDraft);
        console.warn(
          "[committee-chair] minutes draft rejected:",
          check.success
            ? "refs did not resolve"
            : check.error.issues
                .slice(0, 5)
                .map((i) => `${i.path.join(".")}: ${i.message}`)
                .join("; "),
        );
      }
    } catch (err) {
      // budget/rate-limit/outage or unparseable output → deterministic fallback.
      // Logged, never silent: a systematically failing minutes pass would
      // otherwise look like a working (but empty) minutes surface.
      console.warn(
        "[committee-chair] minutes LLM pass failed, using deterministic fallback:",
        err instanceof Error ? err.message : String(err),
      );
      json = null;
    }
  }
  json ??= computeMinutesFallback(opts.agenda, opts.rows, outputLocale);
  return {
    json,
    fallback,
    ...(fallback || !model ? {} : { model }),
    promptVersion: MINUTES_PROMPT_VERSION,
    // Design §8.4: the topic joins the hash — a topic change makes the stored
    // draft regeneration-eligible (the documented blast radius: every
    // UNCONFIRMED stored session becomes regeneration-eligible; CONFIRMED
    // sessions stay frozen because the confirm refusal precedes the hash
    // comparison).
    inputHash: chairInputHash([
      opts.rows.map((r) => [r.id, r.positionMd]),
      opts.agenda,
      opts.topic,
      MINUTES_PROMPT_VERSION,
      model ?? null,
      outputLocale,
    ]),
    createdAt,
    degradedResolutions: fallback ? 0 : degraded,
  };
}

/**
 * The minutes input hash recomputed WITHOUT running the pass — the
 * regeneration eligibility key: regeneration is allowed only while
 * unconfirmed and when this differs from the stored draft's hash or the
 * stored draft is a fallback (ADR-0196 decision 4). Parts are [rows, agenda,
 * topic, MINUTES_PROMPT_VERSION, model] — the same formula runChairMinutes
 * hashes with (design §8.4).
 */
export function minutesInputHashFor(
  topic: string,
  agenda: AgendaIssue[],
  rows: ChairPositionRow[],
  outputLocale: Locale = defaultLocale,
): string {
  return chairInputHash([
    rows.map((r) => [r.id, r.positionMd]),
    agenda,
    topic,
    MINUTES_PROMPT_VERSION,
    llmModel() ?? null,
    outputLocale,
  ]);
}

// ── Minutes v2: turn-engine meetings (ADR-0204 phase 3) ─────────────────────

export { MINUTES_V2_PROMPT_VERSION };

/**
 * The chair minutes pass of a TURN meeting. The model (committee.minutes_turns) only SELECTS
 * the key exchanges per issue — each by turn number, optionally cut to verbatim fragments —
 * and lists open items. Everything else (participants, consensus, votes, outcome, tally,
 * per-seat recommendation, sittings) is read from the stored turns by code, and the full
 * transcript is appendix A, rebuilt at read time. A reference that does not resolve is
 * rejected and counted (logged, recorded in provenance); a quote that is not verbatim is
 * replaced by the whole utterance; any failure of the model degrades to the deterministic
 * draft (excerpt = consensus proposal + close row) with `fallback: true` — never an empty
 * minutes and never a dropped dialogue.
 */
export async function runChairMinutesV2(opts: {
  topic: string;
  agenda: AgendaIssue[];
  records: readonly TurnRecord[];
  currentAttempt: number;
  chairSeat: string;
  seats: readonly string[];
  attempts?: MinutesV2Input["attempts"];
  heldAt?: string;
  name?: SeatNamer;
  /** Test seam: replaces the LLM call (the real caller is used only when the chair LLM is configured). */
  call?: (material: string) => Promise<string>;
  /** Explicit deterministic run (CLI --deterministic): never reach the chair LLM even when one is configured. */
  deterministic?: boolean;
  /** Session output locale (the convener's locale, Q4); defaults to defaultLocale. */
  outputLocale?: Locale;
}): Promise<MinutesPassResult> {
  const createdAt = new Date().toISOString();
  const outputLocale = opts.outputLocale ?? defaultLocale;
  const configured = opts.deterministic ? undefined : llmModel();
  const model = configured ?? (opts.call ? "injected" : undefined);
  const input: MinutesV2Input = {
    agenda: opts.agenda,
    records: opts.records,
    currentAttempt: opts.currentAttempt,
    chairSeat: opts.chairSeat,
    seats: opts.seats,
    attempts: opts.attempts,
    heldAt: opts.heldAt,
    name: opts.name,
    outputLocale,
  };
  const facts = collectIssueFacts(input);
  let selection: ResolvedSelection | null = null;
  if (opts.call || configured) {
    try {
      const params = {
        topic: opts.topic,
        transcript: buildMinutesV2Material(opts.topic, facts, opts.name, outputLocale, { transcriptOnly: true }),
      };
      let text: string;
      if (opts.call) {
        const rendered = renderPrompt("committee.minutes_turns.prompt", {
          outputLocale,
          agentKey: "process-governance-manager",
          params,
        });
        const material = rendered.messages.find((m) => m.role === "user")?.content ?? "";
        text = await opts.call(material);
      } else {
        text = await makeLlmChairMinutesV2(outputLocale)(params);
      }
      const parsedDraft = extractJson(text);
      const check = minutesV2LlmOutputSchema.safeParse(parsedDraft);
      if (check.success) {
        selection = resolveMinutesV2Selection(check.data, facts, input);
        if (selection.rejectedRefs > 0 || selection.repairedQuotes > 0) {
          console.warn(
            `[committee-chair] minutes v2: ${selection.rejectedRefs} reference(s) rejected, ${selection.repairedQuotes} quote(s) repaired:`,
            selection.notes.slice(0, 5).join("; "),
          );
        }
      } else {
        console.warn(
          "[committee-chair] minutes v2 draft rejected:",
          check.error.issues
            .slice(0, 5)
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        );
      }
    } catch (err) {
      console.warn(
        "[committee-chair] minutes v2 LLM pass failed, using deterministic excerpts:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  const json = assembleMinutesV2(input, facts, selection);
  const fallback = json.provenance.source === "fallback";
  return {
    json,
    fallback,
    ...(fallback || !model ? {} : { model }),
    promptVersion: MINUTES_V2_PROMPT_VERSION,
    inputHash: minutesV2InputHash(opts.topic, opts.agenda, opts.records, opts.currentAttempt, model, outputLocale),
    createdAt,
    // v2 resolutions are read from the close rows by code: nothing is silently filled.
    degradedResolutions: 0,
  };
}

function minutesV2InputHash(
  topic: string,
  agenda: readonly AgendaIssue[],
  records: readonly TurnRecord[],
  currentAttempt: number,
  model: string | undefined,
  outputLocale: Locale = defaultLocale,
): string {
  return chairInputHash([
    liveFingerprint(records, currentAttempt),
    agenda,
    topic,
    MINUTES_V2_PROMPT_VERSION,
    model ?? null,
    outputLocale,
  ]);
}

/** The v2 input hash recomputed WITHOUT running the pass (regeneration eligibility, ADR-0196 decision 4). */
export function minutesV2InputHashFor(
  topic: string,
  agenda: readonly AgendaIssue[],
  records: readonly TurnRecord[],
  currentAttempt: number,
  outputLocale: Locale = defaultLocale,
): string {
  return minutesV2InputHash(topic, agenda, records, currentAttempt, llmModel(), outputLocale);
}
