// @version 1.0.0
/**
 * Live predicate for value_chain_link (ADR-0210 decision 9, design
 * 2026-12-09-value-chain-link-supersede-design section 5 and risk R2).
 *
 * Reader contract (same words as ADR-0054): live = `superseded_by IS NULL`.
 * A superseded or retired row stays in the table as history; every reader that
 * treats rows as edges must apply this predicate or it double-counts an edge.
 * Copy `LIVE_LINK_PREDICATE` (or `liveLinkPredicate(alias)`) into any new SQL.
 */
import type { Database } from "bun:sqlite";
import type { CycleEdge } from "./value-chain-cycle.ts";

export const LIVE_LINK_PREDICATE = "superseded_by IS NULL";

/** The predicate qualified with a table alias, for joins (`v.superseded_by IS NULL`). */
export function liveLinkPredicate(alias: string): string {
  return `${alias}.${LIVE_LINK_PREDICATE}`;
}

/**
 * True when the database carries the supersede columns (migration 0206). Only
 * tools that may open a database from before 0206 (the read-only pre-release
 * check) need this; runtime code always runs on a fully migrated database.
 */
export function hasSupersedeColumns(db: Database): boolean {
  return (db.query("SELECT name FROM pragma_table_info('value_chain_link')").all() as { name: string }[]).some(
    (c) => c.name === "superseded_by",
  );
}

/**
 * The one shared edge-loading query (prerelease-db-checks design D2, risk table):
 * live edges for one project, or for every project when `projectId` is omitted.
 * On a database from before 0206 every row is live.
 */
export function loadLiveLinkEdges(db: Database, projectId?: string): (CycleEdge & { project_id: string })[] {
  const live = hasSupersedeColumns(db) ? LIVE_LINK_PREDICATE : "1 = 1";
  const sql = `SELECT id, project_id, from_industry_id, to_industry_id FROM value_chain_link WHERE ${live}`;
  return (
    projectId === undefined
      ? db.query(`${sql} ORDER BY id`).all()
      : db.query(`${sql} AND project_id = ? ORDER BY id`).all(projectId)
  ) as (CycleEdge & { project_id: string })[];
}
