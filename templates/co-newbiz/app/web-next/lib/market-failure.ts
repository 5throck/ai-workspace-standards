// Append-only run failure store (design 2026-12-14 s1-single-source-pinning
// §8.2, D-6, F-1, R-15; migration 0213_market_sizing_run_failure.sql).
//
// audit_log has no metadata column and the analysis row's error_message is
// overwritten, so the per-candidate rejection table / tolerances / violations
// of a blocked run are persisted here. One row = one confirmed failure; there
// is no UPDATE/DELETE path.
import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";

export type RunFailureRoute = "pipeline" | "seed" | "corrections" | "rerun";

export interface RunFailureRow {
  id: string;
  industry_id: string;
  analysis_id: string;
  version_attempt: number;
  code: string;
  route: RunFailureRoute;
  detail_json: string;
  as_of: string;
  created_at: string;
}

export interface RecordRunFailureInput {
  industryId: string;
  analysisId: string;
  code: string;
  route: RunFailureRoute;
  detail: Record<string, unknown>;
  asOf?: string;
  now?: string;
  attemptId?: string;
  baseVersionNo?: number | null;
}

/** Next version the analysis would have saved: COALESCE(MAX(version_no),0)+1. */
export function nextVersionAttempt(db: Database, analysisId: string): number {
  const row = db
    .query("SELECT MAX(version_no) AS m FROM market_sizing_version WHERE analysis_id = ?")
    .get(analysisId) as { m: number | null } | null;
  return (row?.m ?? 0) + 1;
}

export function recordRunFailure(db: Database, input: RecordRunFailureInput): RunFailureRow {
  const id = ulid();
  const attemptId = input.attemptId ?? ulid();
  const now = input.now ?? new Date().toISOString();
  const asOf = input.asOf ?? now;
  const versionAttempt = nextVersionAttempt(db, input.analysisId);
  const detail = {
    ...input.detail,
    attempt_id: attemptId,
    ...(input.baseVersionNo !== undefined && input.baseVersionNo !== null
      ? { base_version_no: input.baseVersionNo }
      : {}),
  };
  db.run(
    `INSERT INTO market_sizing_run_failure
       (id, industry_id, analysis_id, version_attempt, code, route, detail_json, as_of, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.industryId,
      input.analysisId,
      versionAttempt,
      input.code,
      input.route,
      JSON.stringify(detail),
      asOf,
      now,
    ],
  );
  return {
    id,
    industry_id: input.industryId,
    analysis_id: input.analysisId,
    version_attempt: versionAttempt,
    code: input.code,
    route: input.route,
    detail_json: JSON.stringify(detail),
    as_of: asOf,
    created_at: now,
  };
}

/**
 * Never let a failure-store write mask the original error (§8.2): log and
 * return null; callers keep their original failure.
 */
export function recordRunFailureSafe(db: Database, input: RecordRunFailureInput): RunFailureRow | null {
  try {
    return recordRunFailure(db, input);
  } catch (err) {
    console.error("failure_store_write_failed", err);
    return null;
  }
}

export function listRunFailures(db: Database, analysisId: string): RunFailureRow[] {
  return db
    .query("SELECT * FROM market_sizing_run_failure WHERE analysis_id = ? ORDER BY created_at DESC, id DESC")
    .all(analysisId) as RunFailureRow[];
}
