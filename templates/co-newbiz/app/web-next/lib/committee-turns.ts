// committee-turns — the turn-based meeting engine (ADR-0204, design
// 2026-11-20-committee-turn-based-meeting-design §4 / §15). Selected per
// session by meta.engine === "turns" (committee-flags.ts); the round engine
// (deliberation.ts runDeliberationRounds) is untouched and stays the default.
//
// A meeting is a bounded dialogue: for each agenda issue the chair opens the
// issue, seats take ONE short move each (propose | ask | answer | rebut |
// concede | amend | pass) in a deterministic code order (§4.3), the chair puts
// a consensus proposal, and each seat accepts or reserves. Each issue closes
// agreed | narrowed | unresolved. These labels describe the AI exchange only —
// the recommendation and the verbatim dissent come from the unchanged
// buildSynthesis rule (ADR-0096 §6) and the gate_evaluation row is a PROPOSAL;
// no code path here writes gate_decision / route_decision / brownfield_target.
//
// Storage (Q1, no migration): one agent_position row per turn. round = issue
// ordinal; position_md = the utterance + a <!--position-meta:{kind:"turn",...}-->
// tail (TurnMeta). `seq` is allocated as max+1 inside the same immediate
// transaction as the INSERT (insertTurn) and is never reused, so it orders
// turns across issues and sittings even when created_at ties. Chair mechanics
// (open / call / propose_consensus / close / resume / pass_on_behalf) are rows
// under the chair's agent_key; a timed-out human turn is a chair
// pass_on_behalf row, never a human row with NULL human_user_id (0065
// invariant) and never invented words.
//
// The module is DB-aware but session-agnostic: committee-session.ts owns
// meta_json, resume claiming and the human endpoints, and injects progress
// persistence through RunTurnMeetingOpts.onProgress. LLM access is the
// injected CallTurn seam; there is NO silent fallback — a call error or three
// consecutive unusable turns stop the run (TurnEngineError → failed_at).
import { z } from "zod";
import { COMMITTEE_SEAT_LABEL_KEY } from "./label-keys.ts";
import { renderFragment, renderPrompt, type RenderPromptResult } from "./prompts.ts";
import { committeeText, committeeProse, seatDisplayNameIn } from "./committee-text.ts";
import { catalogText, encodeProseRef, parseStoredProseRef, type ProseRef } from "./localization/prose.ts";
import { translateProseValue } from "./localization/server-prose.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";
import { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import {
  finishProcessRun,
  insertProcessRun,
  nowIso,
  type CallAgent,
  type EntityRef,
  type Recommendation,
  type RunOpts,
} from "./agent-orchestrator.ts";
import {
  buildSynthesis,
  estimateTokens,
  type AgendaIssue,
  type AgendaParticipant,
  type DeliberationResult,
  type MinutesPassResult,
  type SynthesisPositionInput,
} from "./deliberation.ts";
import type { MeetingAwaiting, MeetingPhase, MeetingProgress } from "./committee-progress.ts";

// ── Vocabulary ─────────────────────────────────────────────────────────────

export const SEAT_MOVES = ["propose", "ask", "answer", "rebut", "concede", "amend", "pass"] as const;
export const VOTE_MOVES = ["accept", "reserve"] as const;
/** A non-participant asks for the floor once per issue (the chair then grants or declines). */
export const FLOOR_MOVES = ["request_floor"] as const;
export const CHAIR_MOVES = [
  "open",
  "call",
  "propose_consensus",
  "close",
  "resume",
  "pass_on_behalf",
  "grant_floor",
  "decline_floor",
] as const;
/** A human's utterance when the chair gave them the floor (hybrid). */
export const HUMAN_MOVES = ["speak"] as const;
export type SeatMove = (typeof SEAT_MOVES)[number];
export type VoteMove = (typeof VOTE_MOVES)[number];
export type FloorMove = (typeof FLOOR_MOVES)[number];
export type ChairMove = (typeof CHAIR_MOVES)[number];
export type TurnMove = SeatMove | VoteMove | FloorMove | ChairMove | (typeof HUMAN_MOVES)[number];
export type TurnRole = "seat" | "chair" | "human";
export type IssueOutcome = "agreed" | "narrowed" | "unresolved";
export type Stance = "for" | "against" | "conditional" | "unsure";

const ALL_MOVES = [...SEAT_MOVES, ...VOTE_MOVES, ...FLOOR_MOVES, ...CHAIR_MOVES, ...HUMAN_MOVES] as const;

/** Prompt versions of the turn engine (stored in meta.prompt_versions of a turn session). */
export const TURN_PROMPT_VERSION = "committee.turn@2";
export const CONSENSUS_PROMPT_VERSION = "committee.consensus@2";
export const FLOOR_PROMPT_VERSION = "committee.floor@1";

export interface TurnBudgets {
  /** Per issue: min(perIssueCap, perIssueMultiplier x seats) discussion turns. */
  perIssueMultiplier: number;
  perIssueCap: number;
  /** Discussion turns per meeting (chair mechanics and votes excluded). */
  turnsTotalMax: number;
  /** Agent compute per sitting; human wait is excluded (§15.2). */
  wallClockMs: number;
  /** Bounded wait for one human turn. */
  humanWaitPerTurnMs: number;
  /** Total human wait per meeting; past it, human calls are skipped as pass. */
  humanWaitTotalMs: number;
}

/** Owner-confirmed defaults (Q2, §15.2): 3 x seats (max 12) / 40 / 8 min; 3 min per human turn, 20 min total. */
export const DEFAULT_TURN_BUDGETS: TurnBudgets = {
  perIssueMultiplier: 3,
  perIssueCap: 12,
  turnsTotalMax: 40,
  wallClockMs: 8 * 60_000,
  humanWaitPerTurnMs: 3 * 60_000,
  humanWaitTotalMs: 20 * 60_000,
};

/** Consecutive unusable outputs that stop the run (design §4.5). */
export const MAX_CONSECUTIVE_FAILED_TURNS = 3;

/** Error with a stable code; failed_at.error_code carries the code, never the message. */
export class TurnEngineError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "TurnEngineError";
    this.code = code;
  }
}

// ── Tail contract (position-meta of a turn row) ────────────────────────────

export const turnMetaSchema = z.object({
  kind: z.literal("turn"),
  seq: z.number().int().min(1),
  attempt: z.number().int().min(1),
  issue_index: z.number().int().min(1),
  issue_id: z.string().optional(),
  role: z.enum(["seat", "chair", "human"]),
  /** Seat key (a role, never a person). Humans speak as their registry seat or "human". */
  speaker_seat: z.string().min(1),
  move: z.enum(ALL_MOVES),
  addressed_to: z.string().optional(),
  /** agent_position.id of the turn this one answers. */
  responds_to_turn: z.string().optional(),
  stance: z.enum(["for", "against", "conditional", "unsure"]).optional(),
  vote: z.enum(VOTE_MOVES).optional(),
  /** Final-stance fields on votes / human turns; feed buildSynthesis. */
  recommendation: z.enum(["go", "hold", "kill"]).optional(),
  veto_dissent: z.boolean().optional(),
  confidence: z.number().min(0).max(100).optional(),
  /** propose_consensus: agent_position ids the proposal rests on. */
  rests_on: z.array(z.string()).optional(),
  /** close: how the issue ended. */
  outcome: z.enum(["agreed", "narrowed", "unresolved"]).optional(),
  votes: z
    .object({
      accept: z.number(),
      reserve: z.number(),
      abstain: z.number(),
      /** Seats that did not take part in the issue (never counted as accept). */
      not_participating: z.number().optional(),
    })
    .optional(),
  /** open rows: the seats (keys) that take discussion turns on the issue. */
  participants: z.array(z.string()).optional(),
  /** close rows: the seats (keys) that sat the issue out. */
  non_participants: z.array(z.string()).optional(),
  /** Why: "budget" | "human_timeout" | "human_wait_cap" | "consensus_failed" | "resume" | "mentioned" | "floor_granted" | "floor_limit" | "turn_cap". */
  reason: z.string().optional(),
  /** pass_on_behalf: the seat the chair passed for. */
  for_seat: z.string().optional(),
  /** A turn stored as pass because its output was unusable twice. */
  error: z.string().optional(),
});
export type TurnMeta = z.infer<typeof turnMetaSchema>;

const POSITION_META_RE = /<!--position-meta:([\s\S]*?)-->/;

export interface VoteTally {
  accept: number;
  reserve: number;
  abstain: number;
  /** Seats that did not take part in the issue; never counted as accept. */
  not_participating?: number;
}

export interface TurnRecord {
  /** agent_position.id — the id minutes refs resolve to. */
  id: string;
  seq: number;
  attempt: number;
  issueIndex: number;
  issueId?: string;
  role: TurnRole;
  speaker: string;
  move: TurnMove;
  addressedTo?: string;
  respondsToTurn?: string;
  stance?: Stance;
  vote?: VoteMove;
  recommendation?: Recommendation;
  vetoDissent?: boolean;
  confidence?: number;
  restsOn?: string[];
  outcome?: IssueOutcome;
  votes?: VoteTally;
  participants?: string[];
  nonParticipants?: string[];
  reason?: string;
  forSeat?: string;
  error?: string;
  /** The utterance without the position-meta tail (refs resolved in default locale). */
  utterance: string;
  /** Stored deterministic prose reference when the utterance was written as code + params. */
  utteranceRef?: ProseRef;
  memberType: "agent" | "human";
  agentKey: string | null;
  humanUserId: string | null;
  /** Stored text including the tail (what dissent_json copies verbatim). */
  positionMd: string;
  createdAt: string;
}

/** Parse a stored row into a TurnRecord; null for legacy round rows (no kind:"turn" tail). */
export function parseTurnRow(row: {
  id: string;
  position_md: string;
  member_type: string;
  agent_key: string | null;
  human_user_id: string | null;
  created_at: string;
}): TurnRecord | null {
  const m = row.position_md.match(POSITION_META_RE);
  if (!m) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(m[1]);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || (raw as { kind?: unknown }).kind !== "turn") return null;
  const parsed = turnMetaSchema.safeParse(raw);
  if (!parsed.success) return null;
  const t = parsed.data;
  const rawUtterance = row.position_md.replace(POSITION_META_RE, "").trim();
  const utteranceRef = parseStoredProseRef(rawUtterance) ?? undefined;
  return {
    id: row.id,
    seq: t.seq,
    attempt: t.attempt,
    issueIndex: t.issue_index,
    ...(t.issue_id ? { issueId: t.issue_id } : {}),
    role: t.role,
    speaker: t.speaker_seat,
    move: t.move,
    ...(t.addressed_to ? { addressedTo: t.addressed_to } : {}),
    ...(t.responds_to_turn ? { respondsToTurn: t.responds_to_turn } : {}),
    ...(t.stance ? { stance: t.stance } : {}),
    ...(t.vote ? { vote: t.vote } : {}),
    ...(t.recommendation ? { recommendation: t.recommendation } : {}),
    ...(t.veto_dissent ? { vetoDissent: true } : {}),
    ...(t.confidence !== undefined ? { confidence: t.confidence } : {}),
    ...(t.rests_on ? { restsOn: t.rests_on } : {}),
    ...(t.outcome ? { outcome: t.outcome } : {}),
    ...(t.votes ? { votes: t.votes } : {}),
    ...(t.participants ? { participants: t.participants } : {}),
    ...(t.non_participants ? { nonParticipants: t.non_participants } : {}),
    ...(t.reason ? { reason: t.reason } : {}),
    ...(t.for_seat ? { forSeat: t.for_seat } : {}),
    ...(t.error ? { error: t.error } : {}),
    utterance: utteranceRef ? translateProseValue(utteranceRef, defaultLocale) : rawUtterance,
    ...(utteranceRef ? { utteranceRef } : {}),
    memberType: row.member_type === "human" ? "human" : "agent",
    agentKey: row.agent_key,
    humanUserId: row.human_user_id,
    positionMd: row.position_md,
    createdAt: row.created_at,
  };
}

/** True when the stored text carries a turn tail (cheap pre-filter for readers). */
export function isTurnText(positionMd: string): boolean {
  const m = positionMd.match(POSITION_META_RE);
  if (!m) return false;
  try {
    return (JSON.parse(m[1]) as { kind?: unknown } | null)?.kind === "turn";
  } catch {
    return false;
  }
}

/**
 * All turn rows of a run, ordered by seq (the ONLY trustworthy order: created_at
 * can tie within a millisecond and ulid() is not monotonic inside one).
 */
export function loadTurnRecords(runId: string): TurnRecord[] {
  const rows = getDb()
    .query(
      "SELECT id, position_md, member_type, agent_key, human_user_id, created_at FROM agent_position WHERE process_run_id = ?",
    )
    .all(runId) as Array<{
    id: string;
    position_md: string;
    member_type: string;
    agent_key: string | null;
    human_user_id: string | null;
    created_at: string;
  }>;
  const out: TurnRecord[] = [];
  for (const r of rows) {
    const t = parseTurnRow(r);
    if (t) out.push(t);
  }
  return out.sort((a, b) => a.seq - b.seq);
}

// ── Writing turns ──────────────────────────────────────────────────────────

export interface NewTurn {
  role: TurnRole;
  /** Seat key for seats and the chair; the human's seat label for humans. */
  speaker: string;
  move: TurnMove;
  issueIndex: number;
  issueId?: string;
  attempt: number;
  utterance: string;
  /** Deterministic prose written as code + params instead of a locale-specific string. */
  utteranceRef?: ProseRef;
  /** Required when role = "human" (app_user.user_id). */
  humanUserId?: string;
  addressedTo?: string;
  respondsToTurn?: string;
  stance?: Stance;
  vote?: VoteMove;
  recommendation?: Recommendation;
  vetoDissent?: boolean;
  confidence?: number;
  restsOn?: string[];
  outcome?: IssueOutcome;
  votes?: VoteTally;
  participants?: string[];
  nonParticipants?: string[];
  reason?: string;
  forSeat?: string;
  error?: string;
}

/**
 * An utterance can never carry a position-meta tail of its own: the reader takes
 * the FIRST tail in the text, so a model-forged "<!--position-meta:" would
 * otherwise override the engine's tail. Comment delimiters are removed.
 */
export function sanitizeUtterance(text: string): string {
  return text.replace(/<!--/g, "").replace(/-->/g, "").replace(/\r\n/g, "\n").trim().slice(0, 2000);
}

type SqlDb = ReturnType<typeof getDb>;

/**
 * Insert one turn row WITHOUT opening a transaction — the caller must already
 * hold an immediate transaction (insertTurn wraps this; resume claiming calls it
 * inside its own). seq = max(seq of this run's turn rows) + 1; seqs are never
 * reused. Enforces the 0065 invariant: a human row has human_user_id and no
 * agent_key; every other row has agent_key and no human_user_id.
 */
export function insertTurnRow(db: SqlDb, runId: string, t: NewTurn): { id: string; seq: number } {
  if (t.role === "human" && !t.humanUserId) {
    throw new Error(`agent_position invariant violation: human turn by '${t.speaker}' has no human_user_id`);
  }
  const rows = db.query("SELECT position_md FROM agent_position WHERE process_run_id = ?").all(runId) as Array<{
    position_md: string;
  }>;
  let max = 0;
  for (const r of rows) {
    const m = r.position_md.match(POSITION_META_RE);
    if (!m) continue;
    try {
      const j = JSON.parse(m[1]) as { kind?: unknown; seq?: unknown };
      if (j.kind === "turn" && typeof j.seq === "number" && j.seq > max) max = j.seq;
    } catch {
      /* not a turn tail */
    }
  }
  const seq = max + 1;
  const meta: TurnMeta = {
    kind: "turn",
    seq,
    attempt: t.attempt,
    issue_index: t.issueIndex,
    ...(t.issueId ? { issue_id: t.issueId } : {}),
    role: t.role,
    speaker_seat: t.speaker,
    move: t.move,
    ...(t.addressedTo ? { addressed_to: t.addressedTo } : {}),
    ...(t.respondsToTurn ? { responds_to_turn: t.respondsToTurn } : {}),
    ...(t.stance ? { stance: t.stance } : {}),
    ...(t.vote ? { vote: t.vote } : {}),
    ...(t.recommendation ? { recommendation: t.recommendation } : {}),
    ...(t.vetoDissent ? { veto_dissent: true } : {}),
    ...(t.confidence !== undefined ? { confidence: t.confidence } : {}),
    ...(t.restsOn ? { rests_on: t.restsOn } : {}),
    ...(t.outcome ? { outcome: t.outcome } : {}),
    ...(t.votes ? { votes: t.votes } : {}),
    ...(t.participants ? { participants: t.participants } : {}),
    ...(t.nonParticipants ? { non_participants: t.nonParticipants } : {}),
    ...(t.reason ? { reason: t.reason } : {}),
    ...(t.forSeat ? { for_seat: t.forSeat } : {}),
    ...(t.error ? { error: t.error } : {}),
  };
  const id = ulid();
  const isHuman = t.role === "human";
  const body = t.utteranceRef ? encodeProseRef(t.utteranceRef) : sanitizeUtterance(t.utterance);
  db.run(
    `INSERT INTO agent_position (id, process_run_id, member_type, agent_key, human_user_id, position_md, confidence, round, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      id,
      runId,
      isHuman ? "human" : "agent",
      isHuman ? null : t.speaker,
      isHuman ? (t.humanUserId as string) : null,
      `${body}\n<!--position-meta:${JSON.stringify(meta)}-->`,
      null, // confidence column stays NULL for turns (the tail carries it)
      t.issueIndex,
      nowIso(),
    ],
  );
  return { id, seq };
}

/** Insert one turn in its own immediate transaction (seq allocation is atomic with the INSERT). */
export function insertTurn(runId: string, t: NewTurn): { id: string; seq: number } {
  const db = getDb();
  return db.transaction((): { id: string; seq: number } => insertTurnRow(db, runId, t)).immediate();
}

// ── Liveness (resume) ──────────────────────────────────────────────────────

/** Issues that a sitting closed: `${attempt}:${issueIndex}`. */
function closedKeys(records: TurnRecord[]): Set<string> {
  const s = new Set<string>();
  for (const r of records) if (r.role === "chair" && r.move === "close") s.add(`${r.attempt}:${r.issueIndex}`);
  return s;
}

/** True when a turn of a stopped sitting was abandoned: its issue was re-run in a later sitting. */
export function isAbandoned(r: TurnRecord, currentAttempt: number, closed: Set<string>): boolean {
  return r.attempt < currentAttempt && !closed.has(`${r.attempt}:${r.issueIndex}`);
}

/**
 * Rows that still count: the current sitting's rows plus rows of earlier
 * sittings whose issue they closed. Partial turns of a failed sitting are kept
 * in the table (append-only) but excluded here — from live transcripts,
 * consensus input, budgets and synthesis.
 */
export function liveRecords(records: TurnRecord[], currentAttempt: number): TurnRecord[] {
  const closed = closedKeys(records);
  return records.filter((r) => !isAbandoned(r, currentAttempt, closed));
}

export function isIssueClosed(records: TurnRecord[], issueIndex: number): boolean {
  return records.some((r) => r.role === "chair" && r.move === "close" && r.issueIndex === issueIndex);
}

const isSeatMove = (m: TurnMove): m is SeatMove => (SEAT_MOVES as readonly string[]).includes(m);

/** A discussion turn: counted against the budgets (votes and chair mechanics are not). */
function isDiscussionTurn(r: TurnRecord): boolean {
  return (r.role === "seat" && isSeatMove(r.move)) || (r.role === "human" && r.move === "speak");
}

export function discussionTurnCount(live: TurnRecord[]): number {
  return live.filter(isDiscussionTurn).length;
}

// ── Seat display names ─────────────────────────────────────────────────────

/** Display name of the chair in transcripts and prompts (ko master-locale text). */
export const CHAIR_DISPLAY_NAME = catalogText("ko", "common.committee.turns.chair");

/** Display name of the chair in a session locale. */
export function chairDisplayName(locale: string | null | undefined = defaultLocale): string {
  return catalogText(locale ?? defaultLocale, "common.committee.turns.chair");
}

export type SeatNamer = (key: string) => string;

/**
 * Display name of a seat in the default (ko) locale, from
 * common.committee.seat.* via COMMITTEE_SEAT_LABEL_KEY. Unknown keys keep the
 * raw key — it is a registry key, never a person.
 */
export const seatDisplayName: SeatNamer = (key) => {
  const labelKey = COMMITTEE_SEAT_LABEL_KEY[key];
  if (!labelKey) return key;
  const text = catalogText("ko", labelKey);
  return text.length > 0 && text !== labelKey ? text : key;
};

/** Seat namer bound to one output locale. */
export function seatDisplayNameFor(locale: string | null | undefined): SeatNamer {
  return (key) => {
    const labelKey = COMMITTEE_SEAT_LABEL_KEY[key];
    if (!labelKey) return key;
    return seatDisplayNameIn(locale ?? defaultLocale, key, labelKey);
  };
}

const escapeRe = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replace leaked agent keys in an utterance with the seat's display name.
 * The honorific suffix is stripped too (data parsing, class E).
 */
export function scrubSeatKeys(text: string, keys: readonly string[], name: SeatNamer = seatDisplayName): string {
  let out = text;
  const ordered = [...new Set(keys)].sort((x, y) => y.length - x.length);
  const honorific = "\uB2D8";
  for (const key of ordered) {
    const label = key === "process-governance-manager" ? CHAIR_DISPLAY_NAME : name(key);
    if (!label || label === key) continue;
    const re = new RegExp(`(?<![A-Za-z0-9_-])${escapeRe(key)}(${honorific})?(?![A-Za-z0-9_-])`, "gi");
    out = out.replace(re, (_m, suffix: string | undefined) => `${label}${suffix ?? ""}`);
  }
  return out;
}

/** Resolve a seat the model wrote — a key, a display name, either with a trailing honorific — to its key. */
export function resolveSeatName(
  raw: string | null | undefined,
  seats: readonly string[],
  name: SeatNamer = seatDisplayName,
): string | undefined {
  if (!raw) return undefined;
  const norm = (x: string): string =>
    x
      .replace(/\uB2D8$/, "")
      .replace(/\s+/g, "")
      .toLowerCase();
  const want = norm(raw.trim());
  if (!want) return undefined;
  return seats.find((s) => norm(s) === want || norm(name(s)) === want);
}

// ── Participants (per-issue: who takes discussion turns) ───────────────────

/** A seat the engine can name for an issue. `mandatory` = holds veto / mandatory-review authority. */
export interface SeatInfo {
  key: string;
  name: string;
  /** One line of what the seat is for (registry role), prompt context for the chair. */
  role?: string;
  mandatory?: boolean;
}

export const MIN_PARTICIPANTS = 3;
export const MAX_PARTICIPANTS = 5;
/** At most this many non-participants get the floor per issue. */
export const MAX_FLOOR_GRANTS = 2;
export const mandatoryReason = (locale: Locale = defaultLocale): string =>
  committeeText(locale, "turns.mandatory_reason");
export const namedReason = (locale: Locale = defaultLocale): string => committeeText(locale, "turns.named_reason");

const sortByRegistry = (items: AgendaParticipant[], seats: readonly string[]): AgendaParticipant[] =>
  [...items].sort((x, y) => seats.indexOf(x.seat) - seats.indexOf(y.seat));

/**
 * Validate the chair's participants for ONE issue. Only seats of this committee
 * survive (a key or a display name is accepted), duplicates drop, reasons are
 * trimmed to one line. Returns null when fewer than min(3, seats) valid seats
 * remain — the caller then falls back deterministically. Mandatory seats are
 * always added; the list is capped at 5 by trimming non-mandatory seats from
 * the end (mandatory seats are never trimmed).
 */
export function normalizeParticipants(
  raw: unknown,
  seats: readonly string[],
  mandatory: readonly string[],
  name: SeatNamer = seatDisplayName,
  locale: Locale = defaultLocale,
): AgendaParticipant[] | null {
  if (!Array.isArray(raw)) return null;
  const out: AgendaParticipant[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { seat, reason } = item as Record<string, unknown>;
    const key = typeof seat === "string" ? resolveSeatName(seat, seats, name) : undefined;
    if (!key || out.some((p) => p.seat === key)) continue;
    out.push({
      seat: key,
      reason:
        (typeof reason === "string" ? reason : "").replace(/\s+/g, " ").trim().slice(0, 200) ||
        committeeText(locale, "turns.default_reason"),
    });
  }
  if (out.length < Math.min(MIN_PARTICIPANTS, seats.length)) return null;
  for (const m of mandatory) {
    if (seats.includes(m) && !out.some((p) => p.seat === m)) out.push({ seat: m, reason: mandatoryReason(locale) });
  }
  while (out.length > MAX_PARTICIPANTS) {
    let drop = -1;
    for (let i = out.length - 1; i >= 0; i--) {
      if (!mandatory.includes(out[i].seat)) {
        drop = i;
        break;
      }
    }
    if (drop < 0) break;
    out.splice(drop, 1);
  }
  return sortByRegistry(out, seats);
}

/**
 * Deterministic participant choice for one issue (used when the chair's output
 * is missing / invalid, and for stored agendas without participants):
 *  - up to 5 seats → everyone takes part (nothing to select);
 *  - otherwise mandatory seats + the seats that raised the issue + the seats
 *    whose role text overlaps the issue title, filled to 4 seats, ties broken by
 *    a registry rotation over the issue index so the same seats do not sit every
 *    issue. Result is in registry order.
 */
export function fallbackParticipants(
  issue: Pick<AgendaIssue, "title" | "raisedBy">,
  issueIndex: number,
  seats: readonly string[],
  mandatory: readonly string[],
  info: ReadonlyMap<string, SeatInfo> = new Map(),
  name: SeatNamer = seatDisplayName,
  locale: Locale = defaultLocale,
): AgendaParticipant[] {
  const must = seats.filter((s) => mandatory.includes(s));
  if (seats.length <= MAX_PARTICIPANTS) {
    return seats.map((s) => ({
      seat: s,
      reason: must.includes(s) ? mandatoryReason(locale) : committeeText(locale, "turns.small_committee_reason"),
    }));
  }
  const chosen = new Map<string, string>();
  for (const s of must) chosen.set(s, mandatoryReason(locale));
  for (const s of issue.raisedBy ?? []) {
    const key = resolveSeatName(s, seats, name);
    if (key && !chosen.has(key) && chosen.size < MAX_PARTICIPANTS) chosen.set(key, namedReason(locale));
  }
  const tokens = issue.title
    .toLowerCase()
    .split(/[^0-9a-z\uAC00-\uD7A3]+/)
    .filter((t) => t.length >= 2);
  const scored = seats
    .filter((s) => !chosen.has(s))
    .map((s, _i) => {
      const text = `${name(s)} ${info.get(s)?.role ?? ""}`.toLowerCase();
      const score = tokens.filter((t) => text.includes(t)).length;
      const rot = (seats.indexOf(s) - issueIndex + seats.length * 4) % seats.length;
      return { s, score, rot };
    })
    .sort((x, y) => y.score - x.score || x.rot - y.rot);
  const target = Math.max(MIN_PARTICIPANTS, Math.min(4, seats.length));
  for (const { s, score } of scored) {
    if (chosen.size >= target) break;
    chosen.set(s, committeeText(locale, score > 0 ? "turns.overlap_reason" : "turns.spread_reason"));
  }
  return sortByRegistry(
    [...chosen].map(([seat, reason]) => ({ seat, reason })),
    seats,
  );
}

export interface ParticipantsResult {
  agenda: AgendaIssue[];
  /** Ids of the issues whose participants came from the deterministic fallback (empty = all from the chair). */
  fallbackIssueIds: string[];
  notes: string[];
}

/**
 * Make every issue carry valid participants: keep the chair's (validated,
 * mandatory seats added), otherwise fall back deterministically. Every fallback
 * is recorded in `notes` / `fallbackIssueIds` for meta and logged — never silent.
 */
export function ensureAgendaParticipants(
  agenda: readonly AgendaIssue[],
  seats: readonly string[],
  mandatory: readonly string[],
  info: ReadonlyMap<string, SeatInfo> = new Map(),
  name: SeatNamer = seatDisplayName,
  quiet = false,
  locale: Locale = defaultLocale,
): ParticipantsResult {
  const fallbackIssueIds: string[] = [];
  const notes: string[] = [];
  const out = agenda.map((issue, idx) => {
    const given = normalizeParticipants(issue.participants, seats, mandatory, name, locale);
    if (given) return { ...issue, participants: given };
    fallbackIssueIds.push(issue.id);
    notes.push(
      issue.participants === undefined
        ? `${issue.id}: no participants from the chair — deterministic selection`
        : `${issue.id}: chair participants invalid — deterministic selection`,
    );
    return { ...issue, participants: fallbackParticipants(issue, idx + 1, seats, mandatory, info, name, locale) };
  });
  if (notes.length > 0 && !quiet) console.warn(`[committee-turns] participants fallback: ${notes.join("; ")}`);
  return { agenda: out, fallbackIssueIds, notes };
}

// ── Pure rules: speaker order, stop rule, consensus ────────────────────────

export const FIRST_TURN_MOVES: SeatMove[] = ["propose", "ask"];
export const OPEN_TURN_MOVES: SeatMove[] = ["propose", "ask", "rebut", "concede", "amend", "pass"];
export const ANSWER_ONLY: SeatMove[] = ["answer"];
/** A seat that was granted the floor: one substantive turn, no pass / concede. */
export const GUEST_TURN_MOVES: SeatMove[] = ["propose", "ask", "rebut", "amend"];

export interface NextSpeaker {
  seat: string;
  allowed: SeatMove[];
  /** The ask this turn must answer (agent_position.id). */
  answering?: TurnRecord;
  /** The standing proposal was just put: this speaker is asked to test it (question / rebut), not to add to it. */
  challenge?: boolean;
  /** This seat was granted the floor (a non-participant): one turn on the issue. */
  guest?: boolean;
}

export interface SpeakerOpts {
  /** Seats with veto / mandatory-review authority: the first to test a fresh proposal. */
  mandatory?: readonly string[];
  /** Non-participants granted the floor: they answer asks / rebuts and take one turn, never join the rotation. */
  guests?: readonly string[];
}

const withoutAmend = (moves: readonly SeatMove[], amended: boolean): SeatMove[] =>
  amended ? moves.filter((m) => m !== "amend") : [...moves];

/**
 * Deterministic speaker choice (design §4.3). `seats` are the issue's
 * participants in registry order and `issueTurns` are the live seat turns of
 * THIS issue in seq order.
 *   1. a pending `ask` addressed to X → X answers (only `answer` allowed);
 *   2. otherwise the seat named by the most recent unanswered `rebut`;
 *   3. a granted-floor guest that has not spoken takes its one turn;
 *   4. otherwise round-robin over seats that have not spoken on the issue, then
 *      the seat with the fewest turns (registry order breaks ties, and the last
 *      speaker is avoided while another seat is eligible). Right after a
 *      `propose` / `amend` the next speaker is a challenger: an unspoken
 *      mandatory seat first, and the turn is flagged `challenge`;
 *   5. a seat that passed twice on this issue is skipped; a seat that already
 *      amended on this issue cannot amend again.
 * Returns null when no seat is eligible (the discussion ends).
 */
export function nextSpeaker(
  seats: readonly string[],
  issueTurns: readonly TurnRecord[],
  opts: SpeakerOpts = {},
): NextSpeaker | null {
  const guests = opts.guests ?? [];
  const turns = issueTurns.filter((t) => t.role === "seat" && isSeatMove(t.move));
  const passes = new Map<string, number>();
  for (const t of turns) if (t.move === "pass") passes.set(t.speaker, (passes.get(t.speaker) ?? 0) + 1);
  const amended = new Set(turns.filter((t) => t.move === "amend").map((t) => t.speaker));
  const eligible = seats.filter((s) => (passes.get(s) ?? 0) < 2);
  const addressable = [...eligible, ...guests.filter((g) => !seats.includes(g))];
  if (eligible.length === 0) return null;

  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if ((t.move !== "ask" && t.move !== "rebut") || !t.addressedTo) continue;
    const target = t.addressedTo;
    if (target === t.speaker || !addressable.includes(target)) continue;
    if (turns.slice(i + 1).some((x) => x.speaker === target)) continue; // already replied
    if (t.move === "ask") return { seat: target, allowed: ANSWER_ONLY, answering: t };
    return {
      seat: target,
      allowed: withoutAmend(
        OPEN_TURN_MOVES.filter((m) => m !== "answer"),
        amended.has(target),
      ),
    };
  }

  const pendingGuest = guests.find((g) => !turns.some((t) => t.speaker === g));
  if (pendingGuest) {
    return { seat: pendingGuest, allowed: withoutAmend(GUEST_TURN_MOVES, false), guest: true };
  }

  const participantTurns = turns.filter((t) => seats.includes(t.speaker));
  const lastTurn = participantTurns.length > 0 ? participantTurns[participantTurns.length - 1] : undefined;
  const afterProposal = lastTurn !== undefined && (lastTurn.move === "propose" || lastTurn.move === "amend");
  const base = participantTurns.length === 0 ? FIRST_TURN_MOVES : OPEN_TURN_MOVES;
  const mk = (seat: string, challenge: boolean): NextSpeaker => ({
    seat,
    allowed: withoutAmend(base, amended.has(seat)),
    ...(challenge ? { challenge: true } : {}),
  });
  const spoken = new Set(participantTurns.map((t) => t.speaker));
  if (afterProposal) {
    const challenger = (opts.mandatory ?? []).find(
      (m) => eligible.includes(m) && !spoken.has(m) && m !== lastTurn.speaker,
    );
    if (challenger) return mk(challenger, true);
  }
  const unspoken = eligible.find((s) => !spoken.has(s));
  if (unspoken) return mk(unspoken, afterProposal);
  const counts = new Map<string, number>();
  for (const t of participantTurns) counts.set(t.speaker, (counts.get(t.speaker) ?? 0) + 1);
  const last = lastTurn?.speaker;
  const pool = eligible.length > 1 ? eligible.filter((s) => s !== last) : eligible;
  const min = Math.min(...pool.map((s) => counts.get(s) ?? 0));
  const seat = pool.find((s) => (counts.get(s) ?? 0) === min) as string;
  return mk(seat, afterProposal);
}

export type StopReason = "turn_cap" | "converged" | "silent";

/**
 * Per-issue stop rule (design §4.4); the first that holds ends the discussion:
 *  - turn_cap: perIssueMax discussion turns reached (guest turns count);
 *  - converged: every participant spoke and the last full cycle (one turn per
 *    participant) produced only concede / pass / amend — no new rebut, ask or
 *    proposal;
 *  - silent: two full cycles of only pass.
 */
export function shouldStopIssue(
  seats: readonly string[],
  issueTurns: readonly TurnRecord[],
  perIssueMax: number,
): StopReason | null {
  const all = issueTurns.filter((t) => t.role === "seat" && isSeatMove(t.move));
  if (all.length >= perIssueMax) return "turn_cap";
  const turns = all.filter((t) => seats.includes(t.speaker));
  const n = seats.length;
  if (n === 0 || turns.length < n) return null;
  if (!seats.every((s) => turns.some((t) => t.speaker === s))) return null;
  const lastCycle = turns.slice(-n);
  if (lastCycle.every((t) => t.move === "concede" || t.move === "pass" || t.move === "amend")) return "converged";
  if (turns.length >= 2 * n && turns.slice(-2 * n).every((t) => t.move === "pass")) return "silent";
  return null;
}

/** perIssueMax = 3 x participants, capped at 12 (never below 1). */
export function perIssueMax(participantCount: number, b: TurnBudgets): number {
  return Math.max(1, Math.min(b.perIssueCap, b.perIssueMultiplier * participantCount));
}

/**
 * agreed: every voter accepted. narrowed: most voters accepted and the
 * reservations stand verbatim as the narrower point. unresolved: otherwise.
 * `voterCount` is the participants (plus granted-floor seats) — seats that sat
 * the issue out are never voters and never count as accept. Abstentions (a vote
 * whose output was unusable) never count as accept.
 */
export function classifyConsensus(
  votes: { accept: number; reserve: number; abstain: number },
  voterCount: number,
): IssueOutcome {
  if (voterCount > 0 && votes.accept === voterCount) return "agreed";
  if (votes.accept * 2 > voterCount) return "narrowed";
  return "unresolved";
}

/** Non-participants of an issue named (by display name) in an utterance, in registry order. */
export function mentionedSeats(
  text: string,
  candidates: readonly string[],
  name: SeatNamer = seatDisplayName,
): string[] {
  return candidates.filter((s) => {
    const label = name(s);
    return label !== s && text.includes(label);
  });
}

// ── Prompts ────────────────────────────────────────────────────────────────

/** The shared "no repeated disclaimers" rule, rendered from the registry fragment. */
export const NO_DISCLAIMER_RULE = renderFragment("committee.shared.no_disclaimer_rule");

export interface IssueTitle {
  index: number;
  id: string;
  title: string;
}

export function outcomeLabel(locale: Locale | string | null | undefined, outcome: IssueOutcome): string {
  return committeeText(locale, `minutes_v2.outcome.${outcome}`);
}

/** Back-compat master-locale map (existing callers/tests); new code uses outcomeLabel(locale, outcome). */
export const OUTCOME_LABEL: Record<IssueOutcome, string> = {
  agreed: catalogText("ko", "payload.committee.minutes_v2.outcome.agreed"),
  narrowed: catalogText("ko", "payload.committee.minutes_v2.outcome.narrowed"),
  unresolved: catalogText("ko", "payload.committee.minutes_v2.outcome.unresolved"),
};

function labelOf(t: TurnRecord, name: SeatNamer, locale: Locale = defaultLocale): string {
  if (t.role === "chair") return chairDisplayName(locale);
  if (t.role === "human") return committeeText(locale, "minutes_v2.human_suffix", { name: name(t.speaker) });
  return name(t.speaker);
}

function renderTurnLine(t: TurnRecord, name: SeatNamer, locale: Locale = defaultLocale): string {
  const to = t.addressedTo ? ` → ${name(t.addressedTo)}` : "";
  return `#${t.seq} ${labelOf(t, name, locale)} [${t.move}${to}]: ${turnUtterance(t, locale).replace(/\s+/g, " ")}`;
}

/** The utterance of a turn in a requested locale (deterministic rows are code + params). */
export function turnUtterance(
  t: Pick<TurnRecord, "utterance" | "utteranceRef">,
  locale: string | null | undefined = defaultLocale,
): string {
  return t.utteranceRef ? translateProseValue(t.utteranceRef, locale ?? defaultLocale) : t.utterance;
}

/**
 * The transcript a speaker sees: the CURRENT issue verbatim (live rows only),
 * earlier issues compacted to their outcome plus the consensus text, capped at
 * ~8k tokens by dropping the oldest earlier issues first. The current issue is
 * always whole. Structural labels are English (prompt data); display names
 * follow the session locale.
 */
export function buildTurnTranscript(opts: {
  agenda: readonly AgendaIssue[];
  issueIndex: number;
  live: readonly TurnRecord[];
  tokenCap?: number;
  name?: SeatNamer;
  outputLocale?: Locale;
}): string {
  const cap = opts.tokenCap ?? 8000;
  const locale = opts.outputLocale ?? defaultLocale;
  const name = opts.name ?? seatDisplayNameFor(locale);
  const here = opts.live.filter((r) => r.issueIndex === opts.issueIndex && r.move !== "resume");
  const current = here.map((r) => renderTurnLine(r, name, locale));
  const earlier: string[] = [];
  for (let j = 1; j < opts.issueIndex; j++) {
    const rows = opts.live.filter((r) => r.issueIndex === j);
    const close = rows.find((r) => r.role === "chair" && r.move === "close");
    if (!close) continue;
    const cons = rows.find((r) => r.role === "chair" && r.move === "propose_consensus" && !r.error);
    earlier.push(
      `- Issue ${j} (${opts.agenda[j - 1]?.title ?? ""}): ${outcomeLabel(locale, close.outcome ?? "unresolved")}${cons ? ` — consensus: ${turnUtterance(cons, locale).replace(/\s+/g, " ")}` : ""}`,
    );
  }
  let kept = earlier;
  const total = () => estimateTokens([...kept, ...current].join("\n"));
  while (kept.length > 0 && total() > cap) kept = kept.slice(1);
  const parts: string[] = [];
  if (kept.length > 0) parts.push("### Earlier issue outcomes", ...kept, "");
  parts.push(
    `### Issue ${opts.issueIndex} statements so far (full text)`,
    ...(current.length > 0 ? current : ["(no statements yet)"]),
  );
  return parts.join("\n");
}

function agendaLines(agenda: readonly AgendaIssue[], current: number): string[] {
  return agenda.map((a, i) => `- ${i + 1}. ${a.title}${i + 1 === current ? "  <- current issue" : ""}`);
}

/** The roster block: who takes part in this issue (display names + reason), who sits it out. */
function rosterLines(opts: {
  participants: readonly AgendaParticipant[];
  guests: readonly string[];
  name: SeatNamer;
}): string[] {
  const lines = [
    "Participating seats (speak and vote on this issue):",
    ...opts.participants.map((p) => `- ${opts.name(p.seat)}: ${p.reason}`),
  ];
  if (opts.guests.length > 0) lines.push(`Seats granted the floor: ${opts.guests.map(opts.name).join(", ")}`);
  return lines;
}

function userContent(rendered: RenderPromptResult): string {
  return rendered.messages.find((m) => m.role === "user")?.content ?? "";
}

export interface TurnPromptOpts {
  seat: string;
  topic: string;
  agenda: readonly AgendaIssue[];
  issueIndex: number;
  live: readonly TurnRecord[];
  allowed: readonly TurnMove[];
  answering?: TurnRecord;
  participants?: readonly AgendaParticipant[];
  seats: readonly string[];
  guests?: readonly string[];
  challenge?: boolean;
  guest?: boolean;
  name?: SeatNamer;
  outputLocale?: Locale;
}

export function renderTurnPrompt(opts: TurnPromptOpts): RenderPromptResult {
  const locale = opts.outputLocale ?? defaultLocale;
  const name = opts.name ?? seatDisplayNameFor(locale);
  const participants = opts.participants ?? opts.seats.map((seat) => ({ seat, reason: "" }));
  const can = new Set<string>(opts.allowed);
  return renderPrompt("committee.turn.prompt", {
    outputLocale: locale,
    agentKey: opts.seat,
    params: {
      seatName: name(opts.seat),
      topic: opts.topic,
      agenda: agendaLines(opts.agenda, opts.issueIndex).join("\n"),
      transcript: buildTurnTranscript({
        agenda: opts.agenda,
        issueIndex: opts.issueIndex,
        live: opts.live,
        name,
        outputLocale: locale,
      }),
      roster: rosterLines({ participants, guests: opts.guests ?? [], name }).join("\n"),
      canPropose: can.has("propose"),
      canAsk: can.has("ask"),
      canAnswer: can.has("answer"),
      canRebut: can.has("rebut"),
      canConcede: can.has("concede"),
      canAmend: can.has("amend"),
      canPass: can.has("pass"),
      canAccept: can.has("accept"),
      canReserve: can.has("reserve"),
      challenge: opts.challenge === true,
      guest: opts.guest === true,
      hasAnswering: opts.answering !== undefined,
      answeringLabel: opts.answering ? labelOf(opts.answering, name, locale) : "",
      answeringSeq: opts.answering?.seq ?? 0,
    },
  });
}

export function buildTurnPrompt(opts: TurnPromptOpts): string {
  return userContent(renderTurnPrompt(opts));
}

export interface ConsensusPromptOpts {
  chair: string;
  topic: string;
  agenda: readonly AgendaIssue[];
  issueIndex: number;
  live: readonly TurnRecord[];
  name?: SeatNamer;
  outputLocale?: Locale;
}

export function renderConsensusPrompt(opts: ConsensusPromptOpts): RenderPromptResult {
  const locale = opts.outputLocale ?? defaultLocale;
  const name = opts.name ?? seatDisplayNameFor(locale);
  return renderPrompt("committee.consensus.prompt", {
    outputLocale: locale,
    agentKey: opts.chair,
    params: {
      chairName: chairDisplayName(locale),
      topic: opts.topic,
      agenda: agendaLines(opts.agenda, opts.issueIndex).join("\n"),
      transcript: buildTurnTranscript({
        agenda: opts.agenda,
        issueIndex: opts.issueIndex,
        live: opts.live,
        name,
        outputLocale: locale,
      }),
    },
  });
}

export function buildConsensusPrompt(opts: ConsensusPromptOpts): string {
  return userContent(renderConsensusPrompt(opts));
}

export interface VotePromptOpts {
  seat: string;
  topic: string;
  agenda: readonly AgendaIssue[];
  issueIndex: number;
  live: readonly TurnRecord[];
  proposal: string;
  participants?: readonly AgendaParticipant[];
  seats: readonly string[];
  guests?: readonly string[];
  name?: SeatNamer;
  outputLocale?: Locale;
}

export function renderVotePrompt(opts: VotePromptOpts): RenderPromptResult {
  const locale = opts.outputLocale ?? defaultLocale;
  const name = opts.name ?? seatDisplayNameFor(locale);
  const participants = opts.participants ?? opts.seats.map((seat) => ({ seat, reason: "" }));
  return renderPrompt("committee.turn.vote", {
    outputLocale: locale,
    agentKey: opts.seat,
    params: {
      seatName: name(opts.seat),
      topic: opts.topic,
      agenda: agendaLines(opts.agenda, opts.issueIndex).join("\n"),
      transcript: buildTurnTranscript({
        agenda: opts.agenda,
        issueIndex: opts.issueIndex,
        live: opts.live,
        name,
        outputLocale: locale,
      }),
      roster: rosterLines({ participants, guests: opts.guests ?? [], name }).join("\n"),
      proposal: opts.proposal,
    },
  });
}

export function buildVotePrompt(opts: VotePromptOpts): string {
  return userContent(renderVotePrompt(opts));
}

// ── LLM seam ───────────────────────────────────────────────────────────────

export interface TurnRequest {
  kind: "turn" | "vote" | "consensus";
  agentKey: string;
  /** The full user message (system prompt is chosen by the caller from `kind`). */
  prompt: string;
  /** Rendered registry prompt (system + user) with outputLocale metadata; used by makeLlmTurnCaller. */
  rendered?: RenderPromptResult;
  /** Session output locale captured at convene time (Q4). */
  outputLocale?: Locale;
  allowedMoves: readonly TurnMove[];
  issueIndex: number;
  issueId: string;
  /** How many turns this seat already took on this issue (0 = first). */
  seatTurnNo: number;
}
/** Returns the raw model text; throws on any LLM or transport error (no degraded output). */
export type CallTurn = (req: TurnRequest) => Promise<string>;

/** Adapt the committee CallAgent seam (tests / dry runs): its positionMd is the raw JSON reply. */
export function callTurnFromCallAgent(callAgent: CallAgent): CallTurn {
  return async (req) => (await callAgent(req.agentKey, req.prompt)).positionMd;
}

/**
 * Deterministic, scripted turns — no LLM, reproducible. For dry runs (the CLI
 * --deterministic flag) and tests, never a silent fallback: reachable only by
 * explicit injection. Each seat proposes once, then concedes; the red-team seat
 * (risk-officer) reserves with a veto dissent on the vote.
 */
export function deterministicTurnCaller(): CallTurn {
  return async (req) => {
    const red = req.agentKey === "risk-officer";
    if (req.kind === "consensus") {
      const ref = req.prompt.match(/#(\d+)/)?.[1];
      return JSON.stringify({
        proposal: encodeProseRef(committeeProse("turns.deterministic.consensus_proposal")),
        rests_on_turns: ref ? [Number(ref)] : [],
      });
    }
    if (req.kind === "vote") {
      return JSON.stringify({
        move: red ? "reserve" : "accept",
        utterance: encodeProseRef(
          committeeProse(red ? "turns.deterministic.vote_reserve" : "turns.deterministic.vote_accept"),
        ),
        recommendation: red ? "kill" : "go",
        confidence: red ? 80 : 70,
        veto_dissent: red,
      });
    }
    if (req.allowedMoves.length === 1 && req.allowedMoves[0] === "answer") {
      return JSON.stringify({
        move: "answer",
        utterance: encodeProseRef(committeeProse("turns.deterministic.answer")),
        stance: "conditional",
      });
    }
    const move =
      req.seatTurnNo === 0 ? (req.allowedMoves.includes("propose") ? "propose" : req.allowedMoves[0]) : "concede";
    return JSON.stringify({
      move: req.allowedMoves.includes(move as SeatMove) ? move : req.allowedMoves[0],
      utterance: encodeProseRef(
        committeeProse(red ? "turns.deterministic.propose_red" : "turns.deterministic.propose_other"),
      ),
      stance: red ? "against" : "for",
    });
  };
}

// ── Output parsing (zod, tolerant) ─────────────────────────────────────────

/** Pull the outermost JSON object out of a reply that may carry prose / fences / trailing commas. */
export function extractJsonObject(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const body = cleaned.slice(start, end + 1);
  for (const candidate of [body, body.replace(/,\s*([}\]])/g, "$1")]) {
    try {
      return JSON.parse(candidate);
    } catch {
      /* try the repaired form next */
    }
  }
  return null;
}

const ref = z.union([z.string(), z.number()]);
const turnOutputSchema = z.object({
  move: z.string(),
  addressed_to: z.string().nullish().catch(undefined),
  responds_to_turn: ref.nullish().catch(undefined),
  utterance: z
    .string()
    .transform((s) => sanitizeUtterance(s))
    .pipe(z.string().min(1)),
  stance: z.enum(["for", "against", "conditional", "unsure"]).nullish().catch(undefined),
  recommendation: z.enum(["go", "hold", "kill"]).nullish().catch(undefined),
  confidence: z.number().min(0).max(100).nullish().catch(undefined),
  veto_dissent: z.boolean().nullish().catch(undefined),
});
const consensusOutputSchema = z.object({
  proposal: z
    .string()
    .transform((s) => sanitizeUtterance(s))
    .pipe(z.string().min(1)),
  rests_on_turns: z.array(ref).catch([]),
});

export interface ParsedTurn {
  move: TurnMove;
  addressedTo?: string;
  respondsRef?: string | number;
  utterance: string;
  stance?: Stance;
  recommendation?: Recommendation;
  confidence?: number;
  vetoDissent?: boolean;
}

/**
 * Validate one seat/vote reply against the allowed moves and the seat list.
 * Returns {error} when unusable: not JSON, wrong shape, a move outside
 * `allowed`, or an `ask` without a valid addressee (the speaker itself is not
 * one; `seats` are the seats that can be addressed — the issue's participants
 * and granted guests). An unknown `addressed_to` on other moves is dropped,
 * not an error.
 */
export function parseTurnOutput(
  raw: string,
  ctx: { allowed: readonly TurnMove[]; seats: readonly string[]; speaker: string; name?: SeatNamer },
): { ok: true; turn: ParsedTurn } | { ok: false; error: string } {
  const json = extractJsonObject(raw);
  if (json === null) return { ok: false, error: "not_json" };
  const r = turnOutputSchema.safeParse(json);
  if (!r.success) return { ok: false, error: "invalid_shape" };
  const move = r.data.move.trim().toLowerCase() as TurnMove;
  if (!ctx.allowed.includes(move)) return { ok: false, error: "move_not_allowed" };
  // The model is asked for a display name; a key (or either with a trailing honorific suffix) is accepted too.
  const addressed = resolveSeatName(r.data.addressed_to, ctx.seats, ctx.name);
  const validAddressee = addressed && addressed !== ctx.speaker ? addressed : undefined;
  if (move === "ask" && !validAddressee) return { ok: false, error: "ask_needs_addressee" };
  return {
    ok: true,
    turn: {
      move,
      ...(validAddressee ? { addressedTo: validAddressee } : {}),
      ...(r.data.responds_to_turn != null ? { respondsRef: r.data.responds_to_turn } : {}),
      utterance: r.data.utterance,
      ...(r.data.stance ? { stance: r.data.stance } : {}),
      ...(r.data.recommendation ? { recommendation: r.data.recommendation } : {}),
      ...(r.data.confidence != null ? { confidence: Math.round(r.data.confidence) } : {}),
      ...(r.data.veto_dissent === true ? { vetoDissent: true } : {}),
    },
  };
}

export function parseConsensusOutput(
  raw: string,
): { ok: true; proposal: string; refs: Array<string | number> } | { ok: false; error: string } {
  const json = extractJsonObject(raw);
  if (json === null) return { ok: false, error: "not_json" };
  const r = consensusOutputSchema.safeParse(json);
  if (!r.success) return { ok: false, error: "invalid_shape" };
  return { ok: true, proposal: r.data.proposal, refs: r.data.rests_on_turns };
}

/** Resolve a model-supplied turn reference (seq number, "#7", "7" or an id) to an agent_position.id in `rows`. */
export function resolveTurnRef(refValue: string | number | undefined, rows: readonly TurnRecord[]): string | undefined {
  if (refValue === undefined) return undefined;
  const s = String(refValue).trim().replace(/^#/, "");
  if (/^\d+$/.test(s)) return rows.find((r) => r.seq === Number(s))?.id;
  return rows.find((r) => r.id === s)?.id;
}

// ── Recording helpers for the session layer ────────────────────────────────

export interface HumanTurnInput {
  runId: string;
  attempt: number;
  issueIndex: number;
  issueId?: string;
  seat: string;
  humanUserId: string;
  utterance: string;
  recommendation?: Recommendation;
  vetoDissent?: boolean;
  confidence?: number;
  respondsToTurn?: string;
}

/** A human's turn at an open floor. Runs inside the caller's transaction when `db` is given. */
export function recordHumanTurn(input: HumanTurnInput, db?: SqlDb): { id: string; seq: number } {
  const turn: NewTurn = {
    role: "human",
    speaker: input.seat,
    move: "speak",
    issueIndex: input.issueIndex,
    ...(input.issueId ? { issueId: input.issueId } : {}),
    attempt: input.attempt,
    utterance: input.utterance,
    humanUserId: input.humanUserId,
    ...(input.recommendation ? { recommendation: input.recommendation } : {}),
    ...(input.vetoDissent ? { vetoDissent: true } : {}),
    ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
    ...(input.respondsToTurn ? { respondsToTurn: input.respondsToTurn } : {}),
  };
  return db ? insertTurnRow(db, input.runId, turn) : insertTurn(input.runId, turn);
}

/**
 * The chair passes for a human seat that did not answer. Words are NEVER put in
 * a person's mouth: the row is the chair's, and the line says so.
 */
export function recordPassOnBehalf(
  input: {
    runId: string;
    chair: string;
    attempt: number;
    issueIndex: number;
    issueId?: string;
    forSeat: string;
    reason: "human_timeout" | "human_wait_cap";
    outputLocale?: Locale;
  },
  db?: SqlDb,
): { id: string; seq: number } {
  const locale = input.outputLocale ?? defaultLocale;
  const seat = seatDisplayNameFor(locale)(input.forSeat);
  const turn: NewTurn = {
    role: "chair",
    speaker: input.chair,
    move: "pass_on_behalf",
    issueIndex: input.issueIndex,
    ...(input.issueId ? { issueId: input.issueId } : {}),
    attempt: input.attempt,
    utterance: "",
    utteranceRef: committeeProse(
      input.reason === "human_timeout" ? "turns.pass_on_behalf_timeout" : "turns.pass_on_behalf_cap",
      { seat },
    ),
    reason: input.reason,
    forSeat: input.forSeat,
  };
  return db ? insertTurnRow(db, input.runId, turn) : insertTurn(input.runId, turn);
}

// ── The engine ─────────────────────────────────────────────────────────────

export interface TurnState {
  /** Agent compute (ms) of the current sitting; human wait never counts. */
  agent_elapsed_ms: number;
  /** Total human wait (ms) of the meeting. */
  human_wait_ms: number;
}

export interface RunTurnMeetingOpts extends RunOpts {
  committeeKey: string;
  /** Speaking seats in registry order (agent seats). */
  seats: readonly string[];
  /** Seats with veto / mandatory-review authority — always participants, first to test a proposal. */
  mandatorySeats?: readonly string[];
  /** Registry context per seat (role line) for the deterministic participant fallback. */
  seatInfo?: readonly SeatInfo[];
  topic: string;
  /** The chair: facilitates and votes nothing; evaluated_by of the proposal row. */
  chair: string;
  agenda: readonly AgendaIssue[];
  callTurn: CallTurn;
  gate?: "screening" | "pre_fs" | "target_screening" | "fs" | "dd" | "entity_ic" | "group_ic";
  /** Adopt the session shell; the caller then owns the run's status lifecycle. */
  processRunId?: string;
  /** Hybrid: the chair offers each issue's floor to a human before the consensus. */
  hybrid?: boolean;
  /** Seat label a human speaks for; default "human". */
  humanSeat?: string;
  /** 1-based sitting number; > 1 writes one chair `resume` turn. Default 1. */
  attempt?: number;
  resumedFromIssueIndex?: number;
  startedAt?: string;
  turnState?: Partial<TurnState>;
  budgets?: Partial<TurnBudgets>;
  /** Millisecond clock (tests inject a fake one). */
  clock?: () => number;
  /** Progress + durable state after every phase / issue / speaker change. A throwing hook never fails the run. */
  onProgress?: (progress: MeetingProgress, state: TurnState) => void;
  /** Session output locale (the convener's locale, Q4). */
  outputLocale?: Locale;
  /** Chair minutes pass after the proposal row (never fails the run). */
  chairMinutesPass?: (ctx: {
    processRunId: string;
    topic: string;
    agenda: AgendaIssue[];
    evaluation: { recommendation: Recommendation; dissentJson: string | null };
  }) => Promise<MinutesPassResult | null>;
}

export interface TurnMeetingResult extends Omit<DeliberationResult, "status" | "rounds"> {
  status: "done" | "awaiting_human";
  rounds: DeliberationResult["rounds"];
  /** Seats that took no part in any issue — reported as not participating, never as accept. */
  notParticipating?: string[];
  /** Set when status = "awaiting_human". */
  awaiting?: MeetingAwaiting;
  turnState: TurnState;
}

export async function runTurnMeeting(entity: EntityRef, opts: RunTurnMeetingOpts): Promise<TurnMeetingResult> {
  const adopted = opts.processRunId !== undefined;
  const runId = opts.processRunId ?? insertProcessRun(entity, opts.stage ?? opts.committeeKey, opts);
  const budgets: TurnBudgets = { ...DEFAULT_TURN_BUDGETS, ...opts.budgets };
  const seats = opts.seats;
  const agenda = opts.agenda as AgendaIssue[];
  if (seats.length === 0) throw new TurnEngineError("no_seats", "a turn meeting needs at least one speaking seat");
  if (agenda.length === 0) throw new TurnEngineError("no_agenda", "a turn meeting needs at least one agenda issue");
  const attempt = opts.attempt ?? 1;
  const outputLocale = opts.outputLocale ?? defaultLocale;
  const displayName = seatDisplayNameFor(outputLocale);
  const clock = opts.clock ?? Date.now;
  const t0 = clock();
  const elapsedBase = opts.turnState?.agent_elapsed_ms ?? 0;
  const humanWaitMs = opts.turnState?.human_wait_ms ?? 0;
  const elapsed = (): number => elapsedBase + (clock() - t0);
  const startedAt = opts.startedAt ?? nowIso();
  const mandatory = opts.mandatorySeats ?? [];
  const infoMap = new Map((opts.seatInfo ?? []).map((x) => [x.key, x] as const));
  // Every issue carries participants: the chair's (validated) or the deterministic selection. A stored
  // agenda without them (resume, human edit, direct call) is completed here; the session layer logs
  // and records the fallback in meta before this point.
  const resolvedAgenda = ensureAgendaParticipants(
    agenda,
    seats,
    mandatory,
    infoMap,
    displayName,
    true,
    outputLocale,
  ).agenda;
  const participantsOf = (i: number): AgendaParticipant[] => resolvedAgenda[i - 1]?.participants ?? [];
  const rosterOf = (i: number): string[] => participantsOf(i).map((p) => p.seat);
  const keysToScrub = [...new Set([...seats, opts.chair, ...Object.keys(COMMITTEE_SEAT_LABEL_KEY)])];
  const scrub = (text: string): string => scrubSeatKeys(text, keysToScrub, displayName);
  let failStreak = 0;
  let budgetHit = false;

  const state = (): TurnState => ({ agent_elapsed_ms: Math.round(elapsed()), human_wait_ms: humanWaitMs });
  const load = (): TurnRecord[] => loadTurnRecords(runId);
  const live = (): TurnRecord[] => liveRecords(load(), attempt);
  const budgetExhausted = (): boolean =>
    discussionTurnCount(live()) >= budgets.turnsTotalMax || elapsed() >= budgets.wallClockMs;

  const progress = (
    phase: MeetingPhase,
    ex: { issueIndex?: number; speakerSeat?: string; awaiting?: MeetingAwaiting } = {},
  ): void => {
    if (!opts.onProgress) return;
    try {
      const p: MeetingProgress = {
        engine: "turns",
        phase,
        ...(ex.issueIndex !== undefined
          ? {
              issue_index: ex.issueIndex,
              issue_count: agenda.length,
              issue_title: agenda[ex.issueIndex - 1]?.title,
            }
          : {}),
        ...(ex.speakerSeat !== undefined ? { speaker_seat: ex.speakerSeat } : {}),
        turn_count: discussionTurnCount(live()),
        turn_budget: budgets.turnsTotalMax,
        attempt,
        ...(opts.resumedFromIssueIndex !== undefined && attempt > 1
          ? { resumed_from_issue_index: opts.resumedFromIssueIndex }
          : {}),
        ...(ex.awaiting ? { awaiting: ex.awaiting } : {}),
        started_at: startedAt,
        updated_at: nowIso(),
      };
      opts.onProgress(p, state());
    } catch {
      // progress is observability only — it never fails the run
    }
  };

  const chairTurn = (issueIndex: number, move: ChairMove, utterance: string, extra: Partial<NewTurn> = {}) =>
    insertTurn(runId, {
      role: "chair",
      speaker: opts.chair,
      move,
      issueIndex,
      issueId: agenda[issueIndex - 1]?.id,
      attempt,
      utterance,
      ...extra,
    });

  /** One LLM call with up to two tries for unusable output; a thrown call error is NOT retried or swallowed. */
  async function callParsed<T>(
    req: TurnRequest,
    parse: (raw: string) => { ok: true; value: T } | { ok: false; error: string },
  ): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
    let lastError = "unusable";
    for (let tryNo = 1; tryNo <= 2; tryNo++) {
      const raw = await opts.callTurn(req);
      const parsed = parse(raw);
      if (parsed.ok) return parsed;
      lastError = parsed.error;
    }
    return { ok: false, error: lastError };
  }

  const noteFailure = (): void => {
    failStreak += 1;
    if (failStreak >= MAX_CONSECUTIVE_FAILED_TURNS) {
      throw new TurnEngineError(
        "turn_output_unusable",
        `${MAX_CONSECUTIVE_FAILED_TURNS} consecutive turns produced no usable output`,
      );
    }
  };

  const grantedOf = (rows: readonly TurnRecord[]): string[] =>
    rows
      .filter((r) => r.role === "chair" && r.move === "grant_floor" && r.addressedTo)
      .map((r) => r.addressedTo as string);

  /**
   * Floor requests (cheap, no LLM). After the first proposal of an issue, a
   * non-participant NAMED in a participant's utterance may ask for the floor —
   * at most once per issue and seat. The request row is a machine line under
   * that seat (reason "mentioned"); the chair then grants (the seat takes ONE
   * turn and votes) or declines (reason floor_limit / turn_cap), each recorded
   * as a chair turn. At most MAX_FLOOR_GRANTS grants per issue.
   */
  function handleFloorRequests(i: number, speaker: string, utterance: string, issueCap: number): void {
    const roster = rosterOf(i);
    if (!roster.includes(speaker)) return;
    const rows = live().filter((r) => r.issueIndex === i);
    const seatTurns = rows.filter((r) => r.role === "seat" && isSeatMove(r.move));
    if (!seatTurns.some((t) => t.move === "propose")) return;
    const asked = new Set(rows.filter((r) => r.move === "request_floor").map((r) => r.speaker));
    const outside = seats.filter((s) => !roster.includes(s) && !asked.has(s));
    let grants = grantedOf(rows).length;
    for (const seat of mentionedSeats(utterance, outside)) {
      const req = insertTurn(runId, {
        role: "seat",
        speaker: seat,
        move: "request_floor",
        issueIndex: i,
        issueId: agenda[i - 1]?.id,
        attempt,
        utterance: "",
        utteranceRef: committeeProse("turns.request_floor", { seat: displayName(seat) }),
        reason: "mentioned",
      });
      const turnsNow = seatTurns.length + grants;
      const budgetLeft = discussionTurnCount(live()) < budgets.turnsTotalMax && elapsed() < budgets.wallClockMs;
      const decline =
        grants >= MAX_FLOOR_GRANTS ? "floor_limit" : turnsNow + 1 >= issueCap || !budgetLeft ? "turn_cap" : null;
      if (decline) {
        chairTurn(i, "decline_floor", "", {
          utteranceRef: committeeProse("turns.decline_floor", { seat: displayName(seat) }),
          addressedTo: seat,
          respondsToTurn: req.id,
          reason: decline,
        });
      } else {
        grants += 1;
        chairTurn(i, "grant_floor", "", {
          utteranceRef: committeeProse("turns.grant_floor", { seat: displayName(seat) }),
          addressedTo: seat,
          respondsToTurn: req.id,
          reason: "floor_granted",
        });
      }
    }
  }

  async function discuss(i: number): Promise<"done" | "budget"> {
    const issue = agenda[i - 1];
    const roster = rosterOf(i);
    const participants = participantsOf(i);
    const issueCap = perIssueMax(roster.length, budgets);
    const mandatoryHere = mandatory.filter((m) => roster.includes(m));
    for (;;) {
      const lv = live();
      const here = lv.filter((r) => r.issueIndex === i);
      const issueTurns = here.filter((r) => r.role === "seat" || r.role === "human");
      const guests = grantedOf(here);
      if (shouldStopIssue(roster, issueTurns, issueCap)) return "done";
      if (discussionTurnCount(lv) >= budgets.turnsTotalMax || elapsed() >= budgets.wallClockMs) return "budget";
      const next = nextSpeaker(roster, issueTurns, { mandatory: mandatoryHere, guests });
      if (!next) return "done";
      progress("discussion", { issueIndex: i, speakerSeat: next.seat });
      const seatTurnNo = issueTurns.filter((t) => t.speaker === next.seat && t.move !== "request_floor").length;
      const addressable = [...roster, ...guests.filter((g) => !roster.includes(g))];
      const renderedTurn = renderTurnPrompt({
        seat: next.seat,
        topic: opts.topic,
        agenda: resolvedAgenda,
        issueIndex: i,
        live: lv,
        allowed: next.allowed,
        answering: next.answering,
        participants,
        seats: roster,
        guests,
        challenge: next.challenge,
        guest: next.guest,
        name: displayName,
        outputLocale,
      });
      const req: TurnRequest = {
        kind: "turn",
        agentKey: next.seat,
        prompt: userContent(renderedTurn),
        rendered: renderedTurn,
        outputLocale,
        allowedMoves: next.allowed,
        issueIndex: i,
        issueId: issue.id,
        seatTurnNo,
      };
      const res = await callParsed(req, (raw) => {
        const p = parseTurnOutput(raw, {
          allowed: next.allowed,
          seats: addressable,
          speaker: next.seat,
          name: displayName,
        });
        return p.ok ? { ok: true, value: p.turn } : p;
      });
      if (!res.ok) {
        // Unusable twice: stored as a pass with the error, the meeting continues.
        insertTurn(runId, {
          role: "seat",
          speaker: next.seat,
          move: "pass",
          issueIndex: i,
          issueId: issue.id,
          attempt,
          utterance: "",
          utteranceRef: committeeProse("turns.seat_output_unusable"),
          error: res.error,
        });
        noteFailure();
        continue;
      }
      failStreak = 0;
      const t = res.value;
      const utterance = scrub(t.utterance);
      insertTurn(runId, {
        role: "seat",
        speaker: next.seat,
        move: t.move,
        issueIndex: i,
        issueId: issue.id,
        attempt,
        utterance,
        ...(t.addressedTo ? { addressedTo: t.addressedTo } : {}),
        // An answer always points at the ask it answers (code-decided, not the model's).
        ...(next.answering
          ? { respondsToTurn: next.answering.id }
          : t.respondsRef !== undefined
            ? { respondsToTurn: resolveTurnRef(t.respondsRef, here) }
            : {}),
        ...(t.stance ? { stance: t.stance } : {}),
      });
      handleFloorRequests(i, next.seat, utterance, issueCap);
    }
  }

  /** Close an issue without a vote because a budget ended the meeting. */
  const closeForBudget = (i: number, started: boolean): void => {
    chairTurn(i, "close", "", {
      utteranceRef: committeeProse(started ? "turns.close_budget_started" : "turns.close_budget_skipped", {
        index: i,
        outcome: outcomeLabel(outputLocale, "unresolved"),
      }),
      outcome: "unresolved",
      reason: "budget",
    });
  };

  async function consensusAndVotes(i: number): Promise<void> {
    const issue = agenda[i - 1];
    progress("consensus", { issueIndex: i });
    const lv = live();
    const here = lv.filter((r) => r.issueIndex === i);
    // Voters: the issue's participants plus seats granted the floor. Seats that sat the issue out are
    // not asked and never counted as accept.
    const roster = rosterOf(i);
    const participants = participantsOf(i);
    const guests = grantedOf(here).filter((g) => !roster.includes(g));
    const voters = [...roster, ...guests];
    const nonParticipants = seats.filter((s) => !voters.includes(s));
    const renderedConsensus = renderConsensusPrompt({
      chair: opts.chair,
      topic: opts.topic,
      agenda: resolvedAgenda,
      issueIndex: i,
      live: lv,
      name: displayName,
      outputLocale,
    });
    const cres = await callParsed(
      {
        kind: "consensus",
        agentKey: opts.chair,
        prompt: userContent(renderedConsensus),
        rendered: renderedConsensus,
        outputLocale,
        allowedMoves: ["propose_consensus"],
        issueIndex: i,
        issueId: issue.id,
        seatTurnNo: 0,
      },
      (raw) => {
        const p = parseConsensusOutput(raw);
        return p.ok ? { ok: true, value: p } : p;
      },
    );
    if (!cres.ok) {
      chairTurn(i, "propose_consensus", "", {
        utteranceRef: committeeProse("turns.propose_consensus_failed"),
        error: cres.error,
      });
      noteFailure();
      chairTurn(i, "close", "", {
        utteranceRef: committeeProse("turns.close_consensus_failed", {
          index: i,
          outcome: outcomeLabel(outputLocale, "unresolved"),
        }),
        outcome: "unresolved",
        reason: "consensus_failed",
        nonParticipants,
      });
      return;
    }
    failStreak = 0;
    const proposal = scrub(cres.value.proposal);
    const refs = cres.value.refs
      .map((r) => resolveTurnRef(r, here))
      .filter((x, idx, arr): x is string => x !== undefined && arr.indexOf(x) === idx);
    chairTurn(i, "propose_consensus", proposal, { restsOn: refs });

    const votes = { accept: 0, reserve: 0, abstain: 0 };
    for (const seat of voters) {
      progress("consensus", { issueIndex: i, speakerSeat: seat });
      const renderedVote = renderVotePrompt({
        seat,
        topic: opts.topic,
        agenda: resolvedAgenda,
        issueIndex: i,
        live: live(),
        proposal,
        participants,
        seats: roster,
        guests,
        name: displayName,
        outputLocale,
      });
      const vres = await callParsed(
        {
          kind: "vote",
          agentKey: seat,
          prompt: userContent(renderedVote),
          rendered: renderedVote,
          outputLocale,
          allowedMoves: VOTE_MOVES,
          issueIndex: i,
          issueId: issue.id,
          seatTurnNo: 0,
        },
        (raw) => {
          const p = parseTurnOutput(raw, { allowed: VOTE_MOVES, seats: voters, speaker: seat, name: displayName });
          return p.ok ? { ok: true, value: p.turn } : p;
        },
      );
      if (!vres.ok) {
        votes.abstain += 1;
        insertTurn(runId, {
          role: "seat",
          speaker: seat,
          move: "pass",
          issueIndex: i,
          issueId: issue.id,
          attempt,
          utterance: "",
          utteranceRef: committeeProse("turns.vote_output_unusable"),
          error: vres.error,
        });
        noteFailure();
        continue;
      }
      failStreak = 0;
      const v = vres.value;
      const vote = v.move as VoteMove;
      votes[vote] += 1;
      insertTurn(runId, {
        role: "seat",
        speaker: seat,
        move: vote,
        issueIndex: i,
        issueId: issue.id,
        attempt,
        utterance: scrub(v.utterance),
        vote,
        ...(v.stance ? { stance: v.stance } : {}),
        ...(v.recommendation ? { recommendation: v.recommendation } : {}),
        ...(v.confidence !== undefined ? { confidence: v.confidence } : {}),
        ...(v.vetoDissent ? { vetoDissent: true } : {}),
      });
    }
    const outcome = classifyConsensus(votes, voters.length);
    const extras = [
      votes.abstain > 0 ? committeeText(outputLocale, "turns.close_abstain_part", { count: votes.abstain }) : "",
      nonParticipants.length > 0
        ? committeeText(outputLocale, "turns.close_absent_part", { count: nonParticipants.length })
        : "",
    ].join("");
    chairTurn(i, "close", "", {
      utteranceRef: committeeProse("turns.close", {
        index: i,
        outcome: outcomeLabel(outputLocale, outcome),
        accept: votes.accept,
        reserve: votes.reserve,
        extras,
      }),
      outcome,
      votes: { ...votes, not_participating: nonParticipants.length },
      nonParticipants,
    });
  }

  try {
    // Sitting marker: one chair `resume` turn per restarted sitting.
    if (attempt > 1 && !load().some((r) => r.role === "chair" && r.move === "resume" && r.attempt === attempt)) {
      const all = load();
      const firstOpen = agenda.findIndex((_, idx) => !isIssueClosed(all, idx + 1)) + 1; // 0 = every issue closed
      const from = opts.resumedFromIssueIndex ?? (firstOpen > 0 ? firstOpen : agenda.length);
      chairTurn(from, "resume", "", {
        utteranceRef:
          firstOpen === 0 && opts.resumedFromIssueIndex === undefined
            ? committeeProse("turns.resume_all", { attempt })
            : committeeProse("turns.resume_issue", { attempt, issue: from }),
        reason: "resume",
      });
    }

    for (let i = 1; i <= agenda.length; i++) {
      if (isIssueClosed(load(), i)) continue;
      if (budgetHit || budgetExhausted()) {
        budgetHit = true;
        closeForBudget(i, false);
        continue;
      }
      let rows = live().filter((r) => r.issueIndex === i);
      const issue = agenda[i - 1];
      if (!rows.some((r) => r.role === "chair" && r.move === "open")) {
        progress("discussion", { issueIndex: i });
        chairTurn(i, "open", "", {
          utteranceRef: committeeProse("turns.open", { index: i, count: agenda.length, title: issue.title }),
          participants: rosterOf(i),
        });
        rows = live().filter((r) => r.issueIndex === i);
      }
      const call = rows.find((r) => r.role === "chair" && r.move === "call");
      if (!call) {
        if ((await discuss(i)) === "budget") {
          budgetHit = true;
          closeForBudget(i, true);
          continue;
        }
        if (opts.hybrid) {
          const seat = opts.humanSeat ?? "human";
          if (humanWaitMs >= budgets.humanWaitTotalMs) {
            recordPassOnBehalf({
              runId,
              chair: opts.chair,
              attempt,
              issueIndex: i,
              issueId: issue.id,
              forSeat: seat,
              reason: "human_wait_cap",
              outputLocale,
            });
          } else {
            const called = chairTurn(i, "call", "", {
              utteranceRef: committeeProse("turns.call_human", {
                minutes: Math.round(budgets.humanWaitPerTurnMs / 60_000),
              }),
              addressedTo: seat,
            });
            const nowMs = clock();
            const awaiting: MeetingAwaiting = {
              seat,
              seq: called.seq,
              issue_index: i,
              called_at: new Date(nowMs).toISOString(),
              deadline_at: new Date(nowMs + budgets.humanWaitPerTurnMs).toISOString(),
            };
            progress("awaiting_human", { issueIndex: i, awaiting });
            return {
              processRunId: runId,
              rounds: [],
              evaluation: null,
              status: "awaiting_human",
              awaiting,
              turnState: state(),
            };
          }
        }
      } else {
        // Re-entry at an open floor: answered (human row or chair pass after the call) → go on; else still waiting.
        const answered = live().some(
          (r) => r.issueIndex === i && r.seq > call.seq && (r.role === "human" || r.move === "pass_on_behalf"),
        );
        if (!answered) {
          const awaiting: MeetingAwaiting = {
            seat: call.addressedTo ?? opts.humanSeat ?? "human",
            seq: call.seq,
            issue_index: i,
            called_at: call.createdAt,
            deadline_at: new Date(Date.parse(call.createdAt) + budgets.humanWaitPerTurnMs).toISOString(),
          };
          progress("awaiting_human", { issueIndex: i, awaiting });
          return {
            processRunId: runId,
            rounds: [],
            evaluation: null,
            status: "awaiting_human",
            awaiting,
            turnState: state(),
          };
        }
      }
      await consensusAndVotes(i);
    }

    // Synthesis: the unchanged dissent rule (ADR-0096 §6) over each speaker's latest stated stance.
    progress("consensus");
    const liveNow = live();
    const finalPositions = finalStances(liveNow);
    const synthesis = buildSynthesis(finalPositions);
    const notParticipating = notParticipatingSeats(seats, liveNow);
    const evalId = ulid();
    getDb().run(
      `INSERT INTO gate_evaluation (id, process_run_id, gate, criteria_json, score, evidence_json, recommendation, evaluated_by, created_at, dissent_json)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        evalId,
        runId,
        opts.gate ?? "screening",
        JSON.stringify({
          committee: opts.committeeKey,
          engine: "turns",
          topic: opts.topic,
          // Seats that took no part in any issue: no vote, so neither an accept nor part of the recommendation.
          not_participating: notParticipating,
        }),
        null,
        null,
        synthesis.recommendation,
        opts.chair,
        nowIso(),
        synthesis.dissent_json,
      ],
    );
    let minutesDraft: MinutesPassResult | undefined;
    if (opts.chairMinutesPass) {
      progress("minutes");
      try {
        minutesDraft =
          (await opts.chairMinutesPass({
            processRunId: runId,
            topic: opts.topic,
            agenda,
            evaluation: { recommendation: synthesis.recommendation, dissentJson: synthesis.dissent_json },
          })) ?? undefined;
      } catch {
        minutesDraft = undefined; // a chair pass never fails the run
      }
    }
    if (!adopted) finishProcessRun(runId, "done");
    return {
      processRunId: runId,
      rounds: [],
      evaluation: {
        gateEvaluationId: evalId,
        gate: opts.gate ?? "screening",
        recommendation: synthesis.recommendation,
        dissentJson: synthesis.dissent_json,
      },
      ...(minutesDraft ? { minutesDraft } : {}),
      status: "done",
      notParticipating,
      turnState: state(),
    };
  } catch (err) {
    if (!adopted) finishProcessRun(runId, "failed");
    throw err;
  }
}

/**
 * Seats that took no part in ANY issue (no discussion turn, no vote). They are
 * reported as not participating — never as accept, and they contribute no
 * stance to the synthesis.
 */
export function notParticipatingSeats(seats: readonly string[], live: readonly TurnRecord[]): string[] {
  const took = new Set(live.filter((r) => r.role === "seat" && r.move !== "request_floor").map((r) => r.speaker));
  return seats.filter((s) => !took.has(s));
}

/**
 * Each speaker's LAST stated stance (recommendation / veto flag), in seq order —
 * votes carry it by design, a human turn may too. Fed to buildSynthesis, so the
 * recommendation and the verbatim dissent follow the unchanged rule; the stored
 * text (utterance + tail) is what dissent_json copies.
 */
export function finalStances(live: readonly TurnRecord[]): SynthesisPositionInput[] {
  const latest = new Map<string, SynthesisPositionInput>();
  for (const r of live) {
    if (r.role === "chair" || r.recommendation === undefined) continue;
    const key = r.role === "human" ? `human:${r.humanUserId ?? r.speaker}` : r.speaker;
    latest.set(key, {
      memberKey: r.role === "human" ? (r.humanUserId ?? r.speaker) : r.speaker,
      positionMd: r.positionMd,
      recommendation: r.recommendation,
      vetoDissent: r.vetoDissent === true,
    });
  }
  return [...latest.values()];
}

/** Render a stored turn position text at read time: deterministic turns store
 * a JSON-encoded ProseRef (code + params) before the position-meta tail, so
 * the prefix is translated in the requested locale while the verbatim text of
 * model/human turns passes through unchanged. */
export function renderStoredTurnText(positionMd: string, locale: Locale = defaultLocale): string {
  const tailIdx = positionMd.indexOf("<!--position-meta:");
  const body = (tailIdx >= 0 ? positionMd.slice(0, tailIdx) : positionMd).trim();
  const ref = parseStoredProseRef(body);
  if (!ref) return positionMd;
  const rendered = translateProseValue(ref, locale);
  return tailIdx >= 0 ? `${rendered}\n${positionMd.slice(tailIdx)}` : rendered;
}

// ── Read model (API) ───────────────────────────────────────────────────────

/** One turn as the list / GET endpoints expose it (design §4.7; the frontend contract). */
export interface TurnView {
  /** agent_position.id — what minutes refs (rests_on / turn ids) resolve to. */
  turnId: string;
  /** Global, gapless-per-run, never reused: the `afterSeq` cursor. */
  seq: number;
  /** 1-based sitting that stored the turn. */
  attempt: number;
  /** 1-based agenda issue ordinal (= agent_position.round). */
  issueIndex: number;
  issueId: string | null;
  role: TurnRole;
  /** Seat key (a role, never a person). Humans: their seat label ("human"). */
  speakerSeat: string;
  memberType: "agent" | "human";
  agentKey: string | null;
  humanUserId: string | null;
  move: TurnMove;
  addressedTo: string | null;
  respondsToTurn: string | null;
  vote: VoteMove | null;
  stance: Stance | null;
  recommendation: Recommendation | null;
  vetoDissent: boolean;
  /** close rows: how the issue ended. */
  outcome: IssueOutcome | null;
  /** close rows: vote tally; `not_participating` = seats that sat the issue out (never an accept). */
  votes: VoteTally | null;
  /** open rows: the seats (keys) that take discussion turns on the issue; null elsewhere. */
  participants: string[] | null;
  /** close rows: the seats (keys) that sat the issue out; null elsewhere. */
  nonParticipants: string[] | null;
  /** propose_consensus rows: the turn ids the proposal rests on. */
  restsOn: string[];
  /** "budget" | "human_timeout" | "human_wait_cap" | "consensus_failed" | "resume" | "mentioned" | "floor_granted" | "floor_limit" | "turn_cap" | null. */
  reason: string | null;
  /** pass_on_behalf rows: the seat the chair passed for. */
  forSeat: string | null;
  /** Set on a pass stored because the seat's output was unusable twice. */
  error: string | null;
  /** The utterance, position-meta tail stripped (rendered in the requested locale). */
  utteranceMd: string;
  /** Deterministic prose code when the utterance was written as code + params. */
  utteranceRef?: ProseRef | null;
  /** A turn of a stopped sitting whose issue was re-run: kept, but not part of the live transcript. */
  abandoned: boolean;
  createdAt: string;
}

export function toTurnView(r: TurnRecord, abandoned: boolean, locale: Locale = defaultLocale): TurnView {
  return {
    turnId: r.id,
    seq: r.seq,
    attempt: r.attempt,
    issueIndex: r.issueIndex,
    issueId: r.issueId ?? null,
    role: r.role,
    speakerSeat: r.speaker,
    memberType: r.memberType,
    agentKey: r.agentKey,
    humanUserId: r.humanUserId,
    move: r.move,
    addressedTo: r.addressedTo ?? null,
    respondsToTurn: r.respondsToTurn ?? null,
    vote: r.vote ?? null,
    stance: r.stance ?? null,
    recommendation: r.recommendation ?? null,
    vetoDissent: r.vetoDissent === true,
    outcome: r.outcome ?? null,
    votes: r.votes ?? null,
    participants: r.participants ?? null,
    nonParticipants: r.nonParticipants ?? null,
    restsOn: r.restsOn ?? [],
    reason: r.reason ?? null,
    forSeat: r.forSeat ?? null,
    error: r.error ?? null,
    utteranceMd: turnUtterance(r, locale),
    ...(r.utteranceRef ? { utteranceRef: r.utteranceRef } : {}),
    abandoned,
    createdAt: r.createdAt,
  };
}

/** Views of all turns in seq order, abandoned ones flagged relative to `currentAttempt`. */
export function turnViews(
  records: readonly TurnRecord[],
  currentAttempt: number,
  locale: Locale = defaultLocale,
): TurnView[] {
  const closed = closedKeys(records as TurnRecord[]);
  return records.map((r) => toTurnView(r, isAbandoned(r, currentAttempt, closed), locale));
}
