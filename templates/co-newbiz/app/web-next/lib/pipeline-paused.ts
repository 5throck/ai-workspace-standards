// Paused-pipeline lookup for a whole board (design
// 2026-12-13-deals-period-grouping §10 R1). One query answers "which deals are
// paused right now", replacing the board's former per-opportunity loop over
// /api/opportunities/{id}/pipeline/status (one request per card).
//
// The selection rule is the per-opportunity route's rule, verbatim:
//   order an opportunity's runs across BOTH segments by
//   (is-active DESC, started_at DESC, id DESC) and take the first; it lights a
//   banner only when its status is paused_for_human.
// Non-active runs stay in the candidate set on purpose: a pause superseded by a
// newer completed run must not light a banner.
import type { Database } from "bun:sqlite";

export interface PausedPipelineRun {
  opportunity_id: string;
  pipeline_run_id: string;
  entity_type: "opportunity" | "project";
  entity_id: string;
  paused_reason: string;
  started_at: string;
}

interface RunRow {
  id: string;
  entity_type: "opportunity" | "project";
  entity_id: string;
  status: string;
  paused_reason: string | null;
  started_at: string;
  opportunity_id: string;
}

const ACTIVE = new Set(["running", "paused_for_human"]);

/** (is-active DESC, started_at DESC, id DESC) — the per-opportunity route's order. */
function isBetter(a: RunRow, b: RunRow): boolean {
  const activeA = ACTIVE.has(a.status);
  const activeB = ACTIVE.has(b.status);
  if (activeA !== activeB) return activeA;
  if (a.started_at !== b.started_at) return a.started_at > b.started_at;
  return a.id > b.id;
}

/**
 * Every opportunity whose current run is paused: the per-opportunity route's
 * "newest run, active wins" pick, applied to every opportunity at once.
 * Delete-marked opportunities are excluded (DEC-20261121-01 tombstone rule),
 * matching /api/opportunities. Project-segment visibility is the CALLER's
 * filter — this function answers the data question, the route applies
 * visibleProject.
 */
export function listPausedPipelineRuns(db: Database): PausedPipelineRun[] {
  // Every run of every live opportunity, across both segments. The candidate
  // set must include non-active runs: a historical pause superseded by a newer
  // completed run must NOT light a banner (that is the route's rule too).
  const rows = db
    .query(
      `SELECT r.id, r.entity_type, r.entity_id, r.status, r.paused_reason, r.started_at,
              o.id AS opportunity_id
         FROM pipeline_run r
         JOIN opportunity o
           ON o.deleted_at IS NULL
          AND ((r.entity_type = 'opportunity' AND r.entity_id = o.id)
            OR (r.entity_type = 'project' AND r.entity_id = o.project_id))`,
    )
    .all() as RunRow[];

  const winners = new Map<string, RunRow>();
  for (const row of rows) {
    const current = winners.get(row.opportunity_id);
    if (!current || isBetter(row, current)) winners.set(row.opportunity_id, row);
  }

  const out: PausedPipelineRun[] = [];
  for (const run of winners.values()) {
    if (run.status !== "paused_for_human" || !run.paused_reason) continue;
    out.push({
      opportunity_id: run.opportunity_id,
      pipeline_run_id: run.id,
      entity_type: run.entity_type,
      entity_id: run.entity_id,
      paused_reason: run.paused_reason,
      started_at: run.started_at,
    });
  }
  return out;
}
