import { HttpError } from "./http";

/**
 * Conversation-resume design slice 1 (docs/designs/2026-12-27-co-workspace-conversation-resume-design.md):
 * bounded paging + literal same-team search over the RETAINED answer excerpts.
 *
 * Deliberately NOT here (slice 2, awaiting its storage decision): question/prompt search,
 * any prompt persistence. This module reads only the existing TurnStore rows and returns
 * only the fields the workspace view needs (seq, at, finalText) — no acting principal, no
 * session ids, no token counts.
 *
 * Search is stateless: no index, no query storage, no logging of the query text. The scan
 * is bounded at the store's retention ceiling (100 rows per team) in the authorized request
 * context. Matching is literal substring with locale-independent Unicode lowercasing on
 * both sides — never a RegExp, so query punctuation (parentheses, quantifiers) is inert.
 */

export const HISTORY_QUERY_MAX_CHARS = 200;
export const HISTORY_QUERY_DEFAULT_PAGE = 20;
export const HISTORY_QUERY_MAX_PAGE = 50;
/** TurnStore retains at most 100 rows per team (MAX_TURNS_PER_TENANT) — the scan ceiling. */
export const HISTORY_QUERY_SCAN_ROWS = 100;
/** Body cap for the browser-session query endpoint (history-route review): the payload is
 * a ≤200-char query, an integer cursor and an integer page size — 4 KiB is generous. */
export const HISTORY_QUERY_BODY_CAP = 4096;

export interface HistoryQueryRow {
  seq: number;
  at: string;
  finalText: string;
  /** Slice 2 (ADR 0119): present ONLY for question-enabled teams — the saved question
   * excerpt, or null when the turn predates capture (legacy / unavailable). */
  question?: string | null;
  questionTruncated?: boolean;
  /** Set only when a non-empty query matched: which excerpt(s) hit. */
  match?: "question" | "answer" | "both";
}

export interface HistoryQueryPage {
  results: HistoryQueryRow[];
  /** Cursor for the next (older) page; null when no older match exists (exhausted). */
  nextBeforeSeq: number | null;
}

/** Trim and cap the literal query. Non-string input is a client error. */
export function normalizeHistoryQuery(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") throw new HttpError(400, "query must be a string");
  return raw.trim().slice(0, HISTORY_QUERY_MAX_CHARS);
}

/** Validate the positive-integer cursor. Absent/null → null (first page). */
export function parseHistoryBeforeSeq(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw <= 0) {
    throw new HttpError(400, "beforeSeq must be a positive integer");
  }
  return raw;
}

/** Clamp the page size: default 20, bounded to [1, 50] (design: "page size of 20, cap 50"). */
export function parseHistoryPageSize(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return HISTORY_QUERY_DEFAULT_PAGE;
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    throw new HttpError(400, "pageSize must be an integer");
  }
  return Math.min(HISTORY_QUERY_MAX_PAGE, Math.max(1, raw));
}

/**
 * One bounded page of the authorized team's retained rows in descending seq order.
 * `rows` must already be sorted descending (TurnStore.list ordering). An empty query
 * browses (no filter). The cursor selects a POSITION within this team's rows — it grants
 * no access and carries no other tenant's data.
 */
export function queryHistoryRows(
  rows: HistoryQueryRow[],
  opts: { query?: string; beforeSeq?: number | null; pageSize?: number },
  questions?: Map<number, { excerpt: string; truncated: boolean }> | null,
): HistoryQueryPage {
  const query = normalizeHistoryQuery(opts.query ?? "");
  const beforeSeq = parseHistoryBeforeSeq(opts.beforeSeq ?? null);
  const pageSize = parseHistoryPageSize(opts.pageSize);
  // Scan ceiling: at most the retained rows are examined.
  const scan = rows.slice(0, HISTORY_QUERY_SCAN_ROWS);
  const needle = query.toLowerCase();
  const matching: Array<{ row: HistoryQueryRow; match?: HistoryQueryRow["match"] }> = [];
  for (const raw of scan) {
    if (beforeSeq !== null && raw.seq >= beforeSeq) continue;
    // Purged answers are ABSENT in the transcript view (slice 2: empty text after a
    // privacy purge renders nothing) — but a saved question keeps its row.
    const question = questions?.get(raw.seq);
    const hasAnswer = raw.finalText !== "";
    if (!hasAnswer && !question) continue;
    const merged: HistoryQueryRow = {
      seq: raw.seq,
      at: raw.at,
      finalText: raw.finalText,
      ...(questions ? { question: question?.excerpt ?? null, questionTruncated: question?.truncated === true } : {}),
    };
    const answerHit = hasAnswer && raw.finalText.toLowerCase().includes(needle);
    const questionHit = question !== undefined && question.excerpt.toLowerCase().includes(needle);
    if (needle !== "" && !answerHit && !questionHit) continue;
    // The match badge is part of the question-bearing response shape (enabled teams
    // only) — disabled teams keep the exact slice-1 row shape.
    const match: HistoryQueryRow["match"] | undefined =
      !questions || needle === "" ? undefined : answerHit && questionHit ? "both" : questionHit ? "question" : "answer";
    matching.push({ row: merged, match });
  }
  const results = matching.slice(0, pageSize).map((m) => ({ ...m.row, ...(m.match ? { match: m.match } : {}) }));
  const nextBeforeSeq =
    matching.length > results.length && results.length > 0 ? matching[results.length - 1]!.row.seq : null;
  return { results, nextBeforeSeq };
}

// ── Workspace-level conversation search (home-conversation-search design) ──
// Bounded cross-team scan over SAVED questions for the home "Search conversations"
// action: ≤50 registry entries examined per request, ≤10 eligible teams scanned, ≤20
// results returned, ≤100 retained questions per team (the existing ceiling). Teams are
// walked in deterministic tenant-ID order; a continuation names a position in the sorted
// registry and, when a team's matches were cut, the last returned seq within it. A
// cursor confers no access — every policy check re-runs on continuation.
export const CONV_SEARCH_BODY_CAP = 4096;
export const CONV_SEARCH_TEAM_WINDOW = 50;
export const CONV_SEARCH_MAX_TEAMS = 10;
export const CONV_SEARCH_MAX_RESULTS = 20;
/** Per-team scan ceiling for the workspace search (the existing 100 retained rows). */
export const CONV_SEARCH_SCAN_ROWS = 100;

export interface ConversationContinuation {
  /** Position in the tenant-ID-sorted registry: entries below it are fully consumed. */
  registryIndex: number;
  /** Set when the scan stopped mid-team: continue with rows of seq < lastSeq. */
  lastTeamId?: string;
  lastSeq?: number;
}

export interface ConversationTeamInput {
  tenantId: string;
  teamName: string;
  registryIndex: number;
  /** The team's retained questions, seq ASC (bounded ≤100 by the caller). */
  questions: Array<{ seq: number; at: string; excerpt: string; truncated: boolean }>;
}

export interface ConversationHit {
  teamId: string;
  teamName: string;
  seq: number;
  at: string;
  question: string;
  truncated: boolean;
}

export interface ConversationSearchPage {
  results: ConversationHit[];
  moreResults: boolean;
  next: ConversationContinuation | null;
  exhausted: boolean;
}

/** Validate the continuation body field. Absent → null (fresh scan). Typed
 * invalidation → 400; a stale position (registry shifted) degrades safely at the
 * caller: the team it names simply no longer matches, conferring no access. */
export function parseConversationContinuation(raw: unknown): { registryIndex: number; lastTeamId?: string; lastSeq?: number | null } | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, "continuation must be an object");
  const c = raw as Record<string, unknown>;
  if (typeof c.registryIndex !== "number" || !Number.isInteger(c.registryIndex) || c.registryIndex < 0) {
    throw new HttpError(400, "continuation.registryIndex must be a non-negative integer");
  }
  const out: { registryIndex: number; lastTeamId?: string; lastSeq?: number | null } = { registryIndex: c.registryIndex };
  if (c.lastSeq !== undefined && c.lastSeq !== null) {
    if (typeof c.lastSeq !== "number" || !Number.isInteger(c.lastSeq) || c.lastSeq <= 0) {
      throw new HttpError(400, "continuation.lastSeq must be a positive integer");
    }
    out.lastSeq = c.lastSeq;
  }
  if (c.lastTeamId !== undefined && c.lastTeamId !== null) {
    if (typeof c.lastTeamId !== "string" || !c.lastTeamId.trim()) throw new HttpError(400, "continuation.lastTeamId must be a non-empty string");
    out.lastTeamId = c.lastTeamId.trim();
  }
  return out;
}

/** Match eligible teams' saved questions (literal, Unicode-case-insensitive) under the
 * work caps. `eligible` must be ascending by registryIndex, each with its retained
 * questions in seq ASC. `registrySize` bounds the registry walk; `resumeAt` is the
 * first registry index the request did NOT examine (the window end, or the capped
 * eligible team). A mid-team 20-result cut continues WITHIN that team (lastSeq = the
 * last accepted seq; a cut right at a team's first match resumes at the team itself);
 * a drained eligible list continues at `resumeAt` when any registry entry remains. */
export function searchConversations(
  eligible: ConversationTeamInput[],
  query: string,
  cont: { registryIndex: number; lastTeamId?: string; lastSeq?: number | null } | null,
  registrySize: number,
  resumeAt: number,
): ConversationSearchPage {
  const needle = normalizeHistoryQuery(query).toLowerCase();
  const results: ConversationHit[] = [];
  let moreResults = false;
  let next: ConversationContinuation | null = null;
  for (const team of eligible) {
    const resumed = cont !== null && cont.lastTeamId === team.tenantId && cont.registryIndex === team.registryIndex;
    const seqFloor = resumed && cont?.lastSeq ? cont.lastSeq : null;
    let lastAccepted: number | null = null;
    let teamHasMore = false;
    for (const q of team.questions) {
      if (seqFloor !== null && q.seq <= seqFloor) continue; // resume AFTER the last accepted seq (sequence-ascending scan)
      if (!q.excerpt.toLowerCase().includes(needle)) continue;
      if (results.length >= CONV_SEARCH_MAX_RESULTS) {
        teamHasMore = true;
        break;
      }
      results.push({ teamId: team.tenantId, teamName: team.teamName, seq: q.seq, at: q.at, question: q.excerpt, truncated: q.truncated });
      lastAccepted = q.seq;
    }
    if (teamHasMore) {
      // Cut mid-team → resume within the team (or at its start if nothing was accepted).
      next = lastAccepted === null ? { registryIndex: team.registryIndex } : { registryIndex: team.registryIndex, lastTeamId: team.tenantId, lastSeq: lastAccepted };
      moreResults = true;
      break;
    }
  }
  if (!moreResults && resumeAt < registrySize) {
    next = { registryIndex: resumeAt };
    moreResults = true;
  }
  return { results, moreResults, next, exhausted: !moreResults };
}
