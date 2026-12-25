// @version 1.0.0
/**
 * Persistence for the consolidated S1 evidence review checkpoint
 * (design 2026-12-17-s1-default-evidence-acquisition-design §6, ADR-0235).
 *
 * `s1_evidence_review` links the active publisher evidence run / draft / model
 * digest to the analysis and survives restarts. The existing publisher run and
 * draft tables remain the evidence and decision store; this table only holds
 * the checkpoint pointer, coverage/candidates/comparability preview and the
 * optional base matrix for a first-version (base 0) review.
 */
import type { Database } from "bun:sqlite";

import type {
  EvidenceAcquisitionMode,
  ForecastComparabilityRecord,
  SupportingSourceCandidate,
  EvidenceCoverageSummary,
  EvidenceReviewState,
  MissingActionCode,
} from "./s1-evidence-acquisition.ts";

export interface EvidenceReviewPayload {
  base_version_no: number;
  mode: EvidenceAcquisitionMode;
  run_id: string | null;
  evidence_digest: string | null;
  draft_id: string | null;
  model_digest: string | null;
  coverage_summary: EvidenceCoverageSummary | null;
  comparability: ForecastComparabilityRecord | null;
  supporting_candidates: SupportingSourceCandidate[];
  supporting_source_ids: string[];
  reasons: string[];
  limits: string[];
  budget_state: Record<string, unknown> | null;
  missing_actions: MissingActionCode[];
  base_matrix?: unknown;
  summary?: {
    publisher_pages?: number;
    evidence_found?: number;
    conflicts?: number;
    candidate_count?: number;
    [key: string]: unknown;
  };
  previous_version_no?: number | null;
  error_category?: string | null;
  rejected_reason?: string | null;
}

export interface EvidenceReviewRecord {
  analysis_id: string;
  state: EvidenceReviewState;
  mode: EvidenceAcquisitionMode;
  base_version_no: number;
  run_id: string | null;
  draft_id: string | null;
  model_digest: string | null;
  payload: EvidenceReviewPayload;
  raw_payload: string;
  published_version_no: number | null;
  published_version_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface EvidenceReviewView extends Omit<EvidenceReviewRecord, "payload" | "raw_payload"> {
  coverage_summary: EvidenceCoverageSummary | null;
  comparability: ForecastComparabilityRecord | null;
  supporting_candidates: SupportingSourceCandidate[];
  supporting_source_ids: string[];
  reasons: string[];
  limits: string[];
  budget_state: Record<string, unknown> | null;
  missing_actions: MissingActionCode[];
  summary: Record<string, unknown> | null;
  previous_version_no: number | null;
  error_category: string | null;
  rejected_reason: string | null;
}

function parsePayload(raw: string): EvidenceReviewPayload {
  try {
    const value = JSON.parse(raw) as Partial<EvidenceReviewPayload>;
    if (typeof value !== "object" || value === null) throw new Error("invalid");
    return {
      base_version_no: typeof value.base_version_no === "number" ? value.base_version_no : 0,
      mode: value.mode === "lightweight" ? "lightweight" : "standard",
      run_id: value.run_id ?? null,
      evidence_digest: value.evidence_digest ?? null,
      draft_id: value.draft_id ?? null,
      model_digest: value.model_digest ?? null,
      coverage_summary: value.coverage_summary ?? null,
      comparability: value.comparability ?? null,
      supporting_candidates: Array.isArray(value.supporting_candidates) ? value.supporting_candidates : [],
      supporting_source_ids: Array.isArray(value.supporting_source_ids) ? value.supporting_source_ids : [],
      reasons: Array.isArray(value.reasons) ? value.reasons.filter((r): r is string => typeof r === "string") : [],
      limits: Array.isArray(value.limits) ? value.limits.filter((r): r is string => typeof r === "string") : [],
      budget_state:
        value.budget_state && typeof value.budget_state === "object"
          ? (value.budget_state as Record<string, unknown>)
          : null,
      missing_actions: Array.isArray(value.missing_actions)
        ? value.missing_actions.filter((r): r is MissingActionCode => typeof r === "string")
        : [],
      ...(value.base_matrix !== undefined ? { base_matrix: value.base_matrix } : {}),
      ...(value.summary && typeof value.summary === "object" ? { summary: value.summary } : {}),
      ...(value.previous_version_no !== undefined ? { previous_version_no: value.previous_version_no } : {}),
      ...(value.error_category !== undefined ? { error_category: value.error_category } : {}),
      ...(value.rejected_reason !== undefined ? { rejected_reason: value.rejected_reason } : {}),
    };
  } catch {
    return {
      base_version_no: 0,
      mode: "standard",
      run_id: null,
      evidence_digest: null,
      draft_id: null,
      model_digest: null,
      coverage_summary: null,
      comparability: null,
      supporting_candidates: [],
      supporting_source_ids: [],
      reasons: [],
      limits: [],
      budget_state: null,
      missing_actions: [],
    };
  }
}

interface Row {
  analysis_id: string;
  state: EvidenceReviewState;
  mode: EvidenceAcquisitionMode;
  base_version_no: number;
  run_id: string | null;
  draft_id: string | null;
  model_digest: string | null;
  payload: string;
  published_version_no: number | null;
  published_version_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

function toRecord(row: Row): EvidenceReviewRecord {
  return {
    analysis_id: row.analysis_id,
    state: row.state,
    mode: row.mode,
    base_version_no: row.base_version_no,
    run_id: row.run_id,
    draft_id: row.draft_id,
    model_digest: row.model_digest,
    payload: parsePayload(row.payload),
    raw_payload: row.payload,
    published_version_no: row.published_version_no,
    published_version_id: row.published_version_id,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function evidenceReviewToView(record: EvidenceReviewRecord): EvidenceReviewView {
  const { payload, raw_payload: _raw, ...rest } = record;
  return {
    ...rest,
    coverage_summary: payload.coverage_summary,
    comparability: payload.comparability,
    supporting_candidates: payload.supporting_candidates,
    supporting_source_ids: payload.supporting_source_ids,
    reasons: payload.reasons,
    limits: payload.limits,
    budget_state: payload.budget_state,
    missing_actions: payload.missing_actions,
    summary: payload.summary ?? null,
    previous_version_no: payload.previous_version_no ?? null,
    error_category: payload.error_category ?? null,
    rejected_reason: payload.rejected_reason ?? null,
  };
}

export function getEvidenceReviewRecord(db: Database, analysisId: string): EvidenceReviewRecord | null {
  const row = db.query<Row, [string]>("SELECT * FROM s1_evidence_review WHERE analysis_id = ?").get(analysisId);
  return row ? toRecord(row) : null;
}

export function getEvidenceReview(db: Database, analysisId: string): EvidenceReviewView | null {
  const record = getEvidenceReviewRecord(db, analysisId);
  return record ? evidenceReviewToView(record) : null;
}

export function getEvidenceReviewBaseMatrix(db: Database, analysisId: string): unknown {
  const record = getEvidenceReviewRecord(db, analysisId);
  return record?.payload.base_matrix;
}

export function upsertEvidenceReview(
  db: Database,
  input: {
    analysisId: string;
    state: EvidenceReviewState;
    mode: EvidenceAcquisitionMode;
    baseVersionNo: number;
    runId?: string | null;
    draftId?: string | null;
    modelDigest?: string | null;
    payload: EvidenceReviewPayload;
    actor: string;
    now?: string;
  },
): EvidenceReviewRecord {
  const now = input.now ?? new Date().toISOString();
  const payload = JSON.stringify(input.payload);
  return db
    .transaction(() => {
      db.run(
        `INSERT INTO s1_evidence_review
           (analysis_id, state, mode, base_version_no, run_id, draft_id, model_digest, payload,
            created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(analysis_id) DO UPDATE SET
           state = excluded.state,
           mode = excluded.mode,
           base_version_no = excluded.base_version_no,
           run_id = excluded.run_id,
           draft_id = excluded.draft_id,
           model_digest = excluded.model_digest,
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        [
          input.analysisId,
          input.state,
          input.mode,
          input.baseVersionNo,
          input.runId ?? null,
          input.draftId ?? null,
          input.modelDigest ?? null,
          payload,
          input.actor,
          now,
          now,
        ],
      );
      db.run("UPDATE market_sizing_analysis SET evidence_review_state = ?, evidence_mode = ? WHERE id = ?", [
        input.state,
        input.mode === "lightweight" ? "lightweight" : "standard",
        input.analysisId,
      ]);
      const row = db
        .query<Row, [string]>("SELECT * FROM s1_evidence_review WHERE analysis_id = ?")
        .get(input.analysisId);
      if (!row) throw new Error("Evidence review row missing after upsert.");
      return toRecord(row);
    })
    .immediate();
}

export function updateEvidenceReviewRecord(
  db: Database,
  input: {
    analysisId: string;
    state?: EvidenceReviewState;
    draftId?: string | null;
    modelDigest?: string | null;
    publishedVersionNo?: number | null;
    publishedVersionId?: string | null;
    patchPayload?: Partial<EvidenceReviewPayload>;
    now?: string;
  },
): EvidenceReviewRecord | null {
  const now = input.now ?? new Date().toISOString();
  return db
    .transaction(() => {
      const current = getEvidenceReviewRecord(db, input.analysisId);
      if (!current) return null;
      const nextPayload = { ...current.payload, ...(input.patchPayload ?? {}) };
      const nextState = input.state ?? current.state;
      const nextDraft = input.draftId !== undefined ? input.draftId : current.draft_id;
      const nextDigest = input.modelDigest !== undefined ? input.modelDigest : current.model_digest;
      db.run(
        `UPDATE s1_evidence_review
         SET state = ?, draft_id = ?, model_digest = ?, payload = ?,
             published_version_no = ?, published_version_id = ?, updated_at = ?
         WHERE analysis_id = ?`,
        [
          nextState,
          nextDraft ?? null,
          nextDigest ?? null,
          JSON.stringify(nextPayload),
          input.publishedVersionNo !== undefined ? input.publishedVersionNo : current.published_version_no,
          input.publishedVersionId !== undefined ? input.publishedVersionId : current.published_version_id,
          now,
          input.analysisId,
        ],
      );
      db.run("UPDATE market_sizing_analysis SET evidence_review_state = ? WHERE id = ?", [nextState, input.analysisId]);
      const row = db
        .query<Row, [string]>("SELECT * FROM s1_evidence_review WHERE analysis_id = ?")
        .get(input.analysisId);
      return row ? toRecord(row) : null;
    })
    .immediate();
}

export function setEvidenceReviewState(
  db: Database,
  analysisId: string,
  state: EvidenceReviewState,
  opts?: { now?: string; patchPayload?: Partial<EvidenceReviewPayload> },
): EvidenceReviewRecord | null {
  return updateEvidenceReviewRecord(db, {
    analysisId,
    state,
    ...(opts?.now ? { now: opts.now } : {}),
    ...(opts?.patchPayload ? { patchPayload: opts.patchPayload } : {}),
  });
}

export function attachReviewDraft(
  db: Database,
  input: { analysisId: string; runId: string; draftId: string; modelDigest: string },
): EvidenceReviewRecord | null {
  const current = getEvidenceReviewRecord(db, input.analysisId);
  if (!current || current.run_id !== input.runId) return current;
  return updateEvidenceReviewRecord(db, {
    analysisId: input.analysisId,
    draftId: input.draftId,
    modelDigest: input.modelDigest,
    patchPayload: {
      draft_id: input.draftId,
      model_digest: input.modelDigest,
    },
  });
}

export function markEvidenceReviewPublished(
  db: Database,
  input: {
    analysisId: string;
    versionNo: number;
    versionId: string;
    actor?: string;
    now?: string;
  },
): EvidenceReviewRecord | null {
  return updateEvidenceReviewRecord(db, {
    analysisId: input.analysisId,
    state: "published",
    publishedVersionNo: input.versionNo,
    publishedVersionId: input.versionId,
    ...(input.now ? { now: input.now } : {}),
  });
}

export function markEvidenceReviewCancelledOnManualSeed(
  db: Database,
  input: { analysisId: string; now?: string },
): EvidenceReviewRecord | null {
  const current = getEvidenceReviewRecord(db, input.analysisId);
  if (!current || current.state !== "pending") return current;
  return updateEvidenceReviewRecord(db, {
    analysisId: input.analysisId,
    state: "cancelled",
    ...(input.now ? { now: input.now } : {}),
  });
}

/**
 * Review-state sync for the existing human-only draft decision transaction.
 * Caller already owns the transaction; this performs plain UPDATEs only.
 */
export function applyEvidenceReviewDecisionTx(
  db: Database,
  input: {
    analysisId: string;
    state: "approved" | "rejected";
    draftId: string;
    modelDigest: string;
    reason: string;
    now: string;
  },
): void {
  const row = db
    .query<{ payload: string }, [string]>("SELECT payload FROM s1_evidence_review WHERE analysis_id = ?")
    .get(input.analysisId);
  if (!row) return;
  const payload = parsePayload(row.payload);
  payload.draft_id = input.draftId;
  payload.model_digest = input.modelDigest;
  if (input.state === "rejected") payload.rejected_reason = input.reason;
  db.run(
    `UPDATE s1_evidence_review
     SET state = ?, draft_id = ?, model_digest = ?, payload = ?, updated_at = ?
     WHERE analysis_id = ?`,
    [input.state, input.draftId, input.modelDigest, JSON.stringify(payload), input.now, input.analysisId],
  );
  db.run("UPDATE market_sizing_analysis SET evidence_review_state = ? WHERE id = ?", [input.state, input.analysisId]);
}

/** Pending review awaiting human evidence review (restart-safe checkpoint). */
export function hasPendingEvidenceReview(db: Database, analysisId: string): boolean {
  const row = db
    .query<{ state: string }, [string]>("SELECT state FROM s1_evidence_review WHERE analysis_id = ?")
    .get(analysisId);
  return row?.state === "pending";
}
