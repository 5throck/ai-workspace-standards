// Read-only localization request state from the execution_job queue
// (design 2026-12-21-localization-request-workflow-design §2/§4).
//
// The latest `localize_artifact` job for one (entityType, entityId, target
// locale) determines what the status control shows. No writes, no LLM calls,
// and no source/prompt text are exposed — a failed job is reduced to a short
// sanitized code. Missing execution_job tables in minimal fixtures read as idle.
import type { Database } from "bun:sqlite";

export type LocalizationRequestState = "idle" | "queued" | "running" | "succeeded" | "failed";

export interface LocalizationRequestStatus {
  state: LocalizationRequestState;
  jobId: string | null;
  updatedAt: string | null;
  errorCode: string | null;
}

const IDLE: LocalizationRequestStatus = { state: "idle", jobId: null, updatedAt: null, errorCode: null };

/** Collapse an execution_job.error string to a short machine code. The raw
 * provider/validation text stays in the job row; the UI only needs a safe hint. */
export function sanitizeLocalizationJobError(error: unknown): string {
  const text = typeof error === "string" ? error.toLowerCase() : "";
  if (!text) return "job_failed";
  if (text.includes("timeout")) return "timeout";
  if (text.includes("no source rows")) return "localization_source_missing";
  if (text.includes("validation")) return "validation_failed";
  if (text.includes("mnpi")) return "localization_mnpi_refused";
  if (text.includes("member")) return "localization_membership_required";
  if (text.includes("budget")) return "localization_budget_exhausted";
  if (text.includes("429") || text.includes("rate limit")) return "provider_rate_limited";
  return "job_failed";
}

export function localizationRequestState(
  db: Database,
  entityType: string,
  entityId: string,
  locale: string,
): LocalizationRequestStatus {
  try {
    const row = db
      .query(
        `SELECT id, status, error, updated_at, created_at
         FROM execution_job
         WHERE kind = 'localize_artifact'
           AND json_extract(payload_json, '$.entityType') = ?
           AND json_extract(payload_json, '$.entityId') = ?
           AND COALESCE(json_extract(payload_json, '$.targetLocale'), json_extract(payload_json, '$.target_locale')) = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
      )
      .get(entityType, entityId, locale) as
      | { id: string; status: string; error: string | null; updated_at: string | null; created_at: string }
      | undefined;
    if (!row) return { ...IDLE };
    const updatedAt = row.updated_at ?? row.created_at ?? null;
    if (row.status === "queued" || row.status === "running" || row.status === "succeeded") {
      return { state: row.status, jobId: row.id, updatedAt, errorCode: null };
    }
    if (row.status === "failed") {
      return { state: "failed", jobId: row.id, updatedAt, errorCode: sanitizeLocalizationJobError(row.error) };
    }
    if (row.status === "cancelled") {
      return { state: "failed", jobId: row.id, updatedAt, errorCode: "cancelled" };
    }
    return { ...IDLE };
  } catch {
    // Minimal fixture databases may not have execution_job yet — idle is honest.
    return { ...IDLE };
  }
}
