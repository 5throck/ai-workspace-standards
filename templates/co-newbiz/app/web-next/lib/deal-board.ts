// Shared board shapes and the paused-pipeline read for /deals
// (design 2026-12-13-deals-period-grouping §3 decision 6, §10 R1).
//
// Before this module the board fetched the paused state once PER opportunity
// (`/api/opportunities/{id}/pipeline/status` in a loop): 24 cards = 21 requests,
// ~240 cards = ~210 requests — the N+1 that makes a 10× board unusable before
// the grouping changes anything. One batched read replaces it
// (`GET /api/portfolio/paused`), so the request count is O(1) in board size.
"use client";

export type CardTone = "gray" | "amber" | "green";

export interface PausedInfo {
  reason: string;
  link: string | null;
}

/** One paused-pipeline row from GET /api/portfolio/paused (keyed by the run's carrier). */
export interface PausedRow {
  entity_id: string;
  opportunity_id: string;
  paused_reason: string | null;
  deep_link: string | null;
}

export interface BoardCard {
  kind: "opportunity" | "project";
  id: string;
  name: string;
  queryText: string;
  stage: string;
  stageLabel: string;
  holdLabelKeys: string[] | null;
  tone: CardTone;
  hold: boolean;
  track: "greenfield" | "brownfield" | null;
  meta: string;
  href: string;
  /** Registration date (created_at) — the board's grouping axis; null = no date. */
  createdAt: string | null;
  /** "YYYY-MM-DD" in Asia/Seoul for the card meta row. */
  dateText: string | null;
  /**
   * Newest recorded gate decision (gate_decision.decided_at) — the "recent
   * activity" sort key and the second date on the card. NULL means no decision
   * has been recorded for this deal; the card then shows NO activity date
   * rather than repeating the registration date as if it were activity, and the
   * sort places it after every card that genuinely has activity
   * (design 2026-12-13-deals-period-grouping §11.2).
   */
  lastActivityAt: string | null;
  /** "YYYY-MM-DD" in Asia/Seoul of `lastActivityAt`; null when there is none. */
  activityText: string | null;
  /** Promoted projects: the opportunity they came from (S1-S4 live there). */
  sourceHref?: string;
}

/**
 * Build the paused map keyed by the run's CURRENT carrier id (entity_id), not
 * the opportunity id — a project-segment pause lights up the project card, not
 * the source opportunity (same rule as the former per-opportunity read).
 * Rows without a reason are dropped; the caller renders nothing for them.
 */
export function pausedStatesFromRows(rows: readonly PausedRow[]): Record<string, PausedInfo> {
  const out: Record<string, PausedInfo> = {};
  for (const row of rows) {
    if (!row.entity_id || !row.paused_reason) continue;
    out[row.entity_id] = { reason: row.paused_reason, link: row.deep_link };
  }
  return out;
}

/**
 * The ONE paused-state read for the whole board. It takes no id list on
 * purpose: the endpoint answers the paused set for every opportunity the caller
 * can see, so this call is O(1) however many cards the board holds.
 */
export async function loadPausedStates(
  get: <T>(path: string) => Promise<{ data: T }>,
): Promise<Record<string, PausedInfo>> {
  const res = await get<PausedRow[]>("/api/portfolio/paused");
  return pausedStatesFromRows(Array.isArray(res.data) ? res.data : []);
}
