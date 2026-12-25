// Last-activity timestamp for the /deals board (design
// 2026-12-13-deals-period-grouping §11.2 — the "sort by recent activity" item
// the design deferred and then decided to build).
//
// WHAT COUNTS AS ACTIVITY: the newest verdict on the gate funnel —
// `gate_decision.decided_at` for the entity, keyed by
// (entity_type, entity_id) where entity_type is 'opportunity' or 'project' and
// entity_id is that entity's own id (the same join `listGateAging` uses). The
// S4 route decision and the opportunity's own status decision are deliberately
// NOT folded in: the board's question is "did this deal move on the gate
// funnel", and mixing a second record would make the same column mean two
// different things per card.
//
// NO ACTIVITY IS NULL, NEVER A GUESS: an entity with no gate_decision row
// carries `last_activity_at = NULL` and the board says nothing about its
// activity (the card keeps showing its registration date). The SORT still has a
// key for it — the caller falls back to the documented secondary timestamp,
// `created_at`, and orders these cards last (see lib/deal-period.ts).
//
// PERFORMANCE: both board reads (GET /api/opportunities and
// listProjectPipeline) LEFT JOIN the SAME derived table below — one grouped
// scan of gate_decision per request, then one index lookup per row. That is
// what keeps the board at two aggregate scans however many cards it holds; a
// correlated per-row subquery would be re-executed for every card.
// `idx_gate_decision_entity(entity_type, entity_id, gate, decided_at)`
// (migration 0042) is a covering index for the grouped scan — no new index and
// no migration.
import type { Database } from "bun:sqlite";

/** The two carriers a board card can be. Values are interpolated into SQL, so the union is the guard. */
export type ActivityKind = "opportunity" | "project";

/** Alias of the joined derived table. Namespaced so it cannot shadow a carrier alias. */
export const ACTIVITY_ALIAS = "gate_activity";

/** The SELECT-list column produced by `activityJoin` — NULL = no recorded decision. */
export const ACTIVITY_COLUMN = `${ACTIVITY_ALIAS}.last_activity_at`;

/**
 * `LEFT JOIN` fragment carrying `last_activity_at` per entity. `on` is the
 * carrier's id expression (e.g. `opportunity.id`, `p.id`).
 *
 * Kind is interpolated because it is a closed union, not caller input; the
 * carrier id stays a bound column comparison, so the join itself takes no
 * parameters.
 */
export function activityJoin(kind: ActivityKind, on: string): string {
  return (
    `LEFT JOIN (SELECT entity_id, MAX(decided_at) AS last_activity_at ` +
    `FROM gate_decision WHERE entity_type = '${kind}' GROUP BY entity_id) ${ACTIVITY_ALIAS} ` +
    `ON ${ACTIVITY_ALIAS}.entity_id = ${on}`
  );
}

/** The grouped aggregate on its own — same shape as `activityJoin`, for reads that only need the map. */
export function lastActivityByEntity(db: Database, kind: ActivityKind): Map<string, string> {
  const rows = db
    .query(
      `SELECT entity_id, MAX(decided_at) AS last_activity_at
         FROM gate_decision
        WHERE entity_type = ?
        GROUP BY entity_id`,
    )
    .all(kind) as Array<{ entity_id: string; last_activity_at: string }>;
  return new Map(rows.map((r) => [r.entity_id, r.last_activity_at]));
}
