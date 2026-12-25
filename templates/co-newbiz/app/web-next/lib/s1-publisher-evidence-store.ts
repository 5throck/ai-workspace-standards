import { createHash } from "node:crypto";
import type { Database } from "bun:sqlite";

import { appendAudit } from "../../../db/lib/access-control.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import type { SourcedRegionalModel, SourcedRegionalReconciliation } from "./market-sourced-regional-model.ts";
import type {
  EvidenceAcquisitionReviewInfo,
  EvidenceCoverageSummary,
  ForecastComparabilityRecord,
  SupportingSourceCandidate,
} from "./s1-evidence-acquisition.ts";
import { applyEvidenceReviewDecisionTx } from "./s1-evidence-review-store.ts";
import type { PublisherSeriesEvidence } from "./s1-publisher-series.ts";
import type { ProseValue } from "./localization/prose.ts";

interface RunRow {
  id: string;
  analysis_id: string;
  base_version_no: number;
  evidence_digest: string;
  payload: string;
  created_by: string;
  created_at: string;
}

interface DraftRow {
  id: string;
  run_id: string;
  model_digest: string;
  model: string;
  preview: string;
  decision: "approved" | "rejected" | null;
  decision_by: string | null;
  decision_at: string | null;
  decision_reason: string | null;
  created_by: string;
  created_at: string;
}

export type DraftPreview = {
  industry: string;
  baseline_usd_b: number;
  projection_year: number;
  projected_usd_b: number;
  regions: { code: string; label: string; baseline_usd_b: number; projected_usd_b: number }[];
  reconciliation?: SourcedRegionalReconciliation | null;
  limitations: ProseValue[];
  coverage_summary?: EvidenceCoverageSummary | null;
  comparability?: ForecastComparabilityRecord | null;
  supporting_candidates?: SupportingSourceCandidate[];
  missing_actions?: string[];
  reasons?: string[];
};

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function latestPublisherBaseVersion(db: Database, analysisId: string): number {
  return (
    db
      .query<{ version_no: number }, [string]>(
        "SELECT COALESCE(MAX(version_no), 0) AS version_no FROM market_sizing_version WHERE analysis_id = ?",
      )
      .get(analysisId)?.version_no ?? 0
  );
}

export function getPublisherEvidenceRun(db: Database, analysisId: string, runId: string) {
  const row = db
    .query<RunRow, [string, string]>("SELECT * FROM s1_publisher_evidence_run WHERE analysis_id = ? AND id = ?")
    .get(analysisId, runId);
  return row ? viewRun(row) : null;
}

/** Latest stored publisher evidence run (full payload) for rerun reuse. */
export function latestPublisherEvidenceRun(db: Database, analysisId: string) {
  const row = db
    .query<RunRow, [string]>(
      "SELECT * FROM s1_publisher_evidence_run WHERE analysis_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .get(analysisId);
  return row ? viewRun(row) : null;
}

function viewRun(row: RunRow) {
  const { payload, ...meta } = row;
  return { ...meta, evidence: JSON.parse(payload) as PublisherSeriesEvidence };
}

export function listPublisherEvidenceRuns(db: Database, analysisId: string) {
  return db
    .query<Pick<RunRow, "id" | "base_version_no" | "evidence_digest" | "created_at" | "created_by">, [string]>(`
    SELECT id, base_version_no, evidence_digest, created_at, created_by
    FROM s1_publisher_evidence_run
    WHERE analysis_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 25`)
    .all(analysisId);
}

export function recordPublisherEvidenceRun(
  db: Database,
  analysisId: string,
  baseVersion: number,
  evidence: PublisherSeriesEvidence,
  actor: string,
) {
  const payload = JSON.stringify(evidence);
  const digest = hash(
    JSON.stringify({
      ...evidence,
      pages: evidence.pages.map(({ fetched_at: _, ...page }) => page),
    }),
  );
  const createdAt = new Date().toISOString();
  db.run(
    `
    INSERT INTO s1_publisher_evidence_run
      (id, analysis_id, base_version_no, evidence_digest, payload, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (analysis_id, base_version_no, evidence_digest) DO NOTHING`,
    [ulid(), analysisId, baseVersion, digest, payload, actor, createdAt],
  );
  const row = db
    .query<RunRow, [string, number, string]>(`
    SELECT * FROM s1_publisher_evidence_run
    WHERE analysis_id = ? AND base_version_no = ? AND evidence_digest = ?`)
    .get(analysisId, baseVersion, digest);
  if (!row) throw new Error("Publisher evidence run not found after insert.");
  return viewRun(row);
}

function viewDraft(row: DraftRow) {
  const { model, preview, ...rest } = row;
  return { ...rest, model: JSON.parse(model) as SourcedRegionalModel, preview: JSON.parse(preview) as DraftPreview };
}

export function listPublisherEvidenceDrafts(db: Database, runId: string) {
  return db
    .query<DraftRow, [string]>(
      "SELECT * FROM s1_publisher_evidence_draft WHERE run_id = ? ORDER BY created_at DESC, id DESC LIMIT 25",
    )
    .all(runId)
    .map(viewDraft);
}

export function recordPublisherEvidenceDraft(
  db: Database,
  runId: string,
  model: SourcedRegionalModel,
  preview: DraftPreview,
  actor: string,
) {
  const payload = JSON.stringify(model);
  const digest = hash(payload);
  const now = new Date().toISOString();
  const id = ulid();
  return db
    .transaction(() => {
      const inserted = db.run(
        `
      INSERT INTO s1_publisher_evidence_draft (id, run_id, model_digest, model, preview, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (run_id, model_digest) DO NOTHING`,
        [id, runId, digest, payload, JSON.stringify(preview), actor, now],
      );
      if (inserted.changes) appendAudit(db, { actor, action: "s1_publisher_evidence.draft", target: id, now });
      const row = db
        .query<DraftRow, [string, string]>(
          "SELECT * FROM s1_publisher_evidence_draft WHERE run_id = ? AND model_digest = ?",
        )
        .get(runId, digest);
      if (!row) throw new Error("Publisher draft not found after insert.");
      return viewDraft(row);
    })
    .immediate();
}

export function decidePublisherEvidenceDraft(
  db: Database,
  input: {
    analysisId: string;
    runId: string;
    draftId: string;
    digest: string;
    decision: "approved" | "rejected";
    reason: string;
    actor: string;
  },
) {
  return db
    .transaction(() => {
      const run = getPublisherEvidenceRun(db, input.analysisId, input.runId);
      const row = db
        .query<DraftRow, [string, string]>("SELECT * FROM s1_publisher_evidence_draft WHERE id = ? AND run_id = ?")
        .get(input.draftId, input.runId);
      if (!run || !row) return { error: "not_found" } as const;
      if (row.model_digest !== input.digest) return { error: "review_digest_mismatch" } as const;
      if (row.decision) {
        return row.decision === input.decision && row.decision_reason === input.reason
          ? { draft: viewDraft(row) }
          : ({ error: "already_decided" } as const);
      }
      if (run.base_version_no !== latestPublisherBaseVersion(db, input.analysisId)) {
        return { error: "stale_base_version" } as const;
      }
      const now = new Date().toISOString();
      db.run(
        "UPDATE s1_publisher_evidence_draft SET decision = ?, decision_by = ?, decision_at = ?, decision_reason = ? WHERE id = ?",
        [input.decision, input.actor, now, input.reason, input.draftId],
      );
      applyEvidenceReviewDecisionTx(db, {
        analysisId: input.analysisId,
        state: input.decision,
        draftId: input.draftId,
        modelDigest: row.model_digest,
        reason: input.reason,
        now,
      });
      appendAudit(db, {
        actor: input.actor,
        action: "s1_publisher_evidence.review",
        target: `${input.draftId}:${input.decision}`,
        now,
      });
      appendAudit(db, {
        actor: input.actor,
        action: "s1_evidence_acquisition.review_decision",
        target: `${input.analysisId}:${input.draftId}:${input.decision}`,
        now,
      });
      return {
        draft: viewDraft({
          ...row,
          decision: input.decision,
          decision_by: input.actor,
          decision_at: now,
          decision_reason: input.reason,
        }),
      };
    })
    .immediate();
}

export function findPublisherEvidenceApproval(db: Database, analysisId: string, input: SourcedRegionalModel) {
  const runId = input.publisher_evidence_run_id;
  if (!runId) return null;
  const digest = hash(JSON.stringify(input));
  return db
    .query<
      {
        run_id: string;
        base_version_no: number;
        evidence_digest: string;
        draft_id: string;
        model_digest: string;
        preview: string;
        decision_by: string;
        decision_at: string;
        decision_reason: string;
      },
      [string, string, number, string]
    >(`
    SELECT r.id AS run_id, r.base_version_no, r.evidence_digest, d.id AS draft_id,
      d.model_digest, d.preview, d.decision_by, d.decision_at, d.decision_reason
    FROM s1_publisher_evidence_run r JOIN s1_publisher_evidence_draft d ON r.id = d.run_id
    WHERE r.analysis_id = ? AND r.id = ? AND r.base_version_no = ?
      AND d.model_digest = ? AND d.decision = 'approved'`)
    .get(analysisId, runId, input.base_version_no, digest);
}

export function publisherEvidenceReviewInfo(approval: {
  base_version_no: number;
  decision_by: string;
  decision_at: string;
  decision_reason: string | null;
}): EvidenceAcquisitionReviewInfo {
  return {
    decision: "approved",
    decided_by: approval.decision_by,
    decided_at: approval.decision_at,
    reason: approval.decision_reason ?? null,
    base_version_no: approval.base_version_no,
  };
}
